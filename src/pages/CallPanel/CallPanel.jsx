import React, { useState, useEffect, useRef, useCallback } from 'react';
import './CallPanel.css';
import {
  Phone,
  PhoneCall,
  PhoneOff,
  Mic,
  MicOff,
  Pause,
  Play,
  Loader,
  RotateCcw,
  AlertTriangle,
  Plus,
  Trash2,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import { leadService } from '../../services/leadService';
import { readOrderedLeadQueue } from '../../services/orderedLeadQueue';
import { CALL_OUTCOMES } from '../../services/callOutcomes';
import { speechText } from './voiceText';
import { invalidate } from '../../services/cache';
import { callService } from '../../services/callService';
import { localSimCallService } from "../../services/localSimCallService";
import { useAuth } from '../../context/AuthContext';
import PastCallDuration from './PastCallDuration';
import PeriodFilter, { DEFAULT_FILTER, filterLabel } from '../../components/PeriodFilter/PeriodFilter';

// Status colors
const STATUS_COLORS = {
  'New': { bg: '#e0f2fe', color: '#0369a1' },
  'In Progress': { bg: '#fef9c3', color: '#92400e' },
  'Interested': { bg: '#dcfce7', color: '#15803d' },
  'Not Interested': { bg: '#fee2e2', color: '#b91c1c' },
  'Call Back': { bg: '#fef3c7', color: '#b45309' },
  'Converted': { bg: '#d1fae5', color: '#065f46' },
  'Demo Scheduled': { bg: '#e0e7ff', color: '#4338ca' },
  'Not Existing': { bg: '#f3f4f6', color: '#6b7280' },
  'No Answer': { bg: '#f3f4f6', color: '#6b7280' },
  'No Incoming': { bg: '#ffedd5', color: '#9a3412' },
  'Not Reachable / Out of Order': { bg: '#ede9fe', color: '#6d28d9' },
  'No Response': { bg: '#f3f4f6', color: '#6b7280' },
  'Client': { bg: '#dcfce7', color: '#15803d' },
  'Convey to Management': { bg: '#dbeafe', color: '#1d4ed8' },
  'Already Software Using': { bg: '#ede9fe', color: '#6d28d9' },
  'No Need': { bg: '#fee2e2', color: '#b91c1c' },
  'Answering but Not Responded': { bg: '#fef3c7', color: '#92400e' },
  'Contacted': { bg: '#fef9c3', color: '#92400e' },
  'Follow-up': { bg: '#fef3c7', color: '#b45309' },
  'Completed': { bg: '#d1fae5', color: '#065f46' },
};

// Call outcomes the telecaller can choose.


const AGENT_STATUSES = {
  'Available': { label: 'Available', bg: '#dcfce7', canCall: true },
  'Busy': { label: 'Busy', bg: '#fef9c3', canCall: false },
  'Away': { label: 'Away', bg: '#ffedd5', canCall: false },
  'Break': { label: 'Break', bg: '#ede9fe', canCall: false },
  'Lunch': { label: 'Lunch', bg: '#fce7f3', canCall: false },
  'Offline': { label: 'Offline', bg: '#fee2e2', canCall: false },
};

const AVATAR_COLORS = ['#7b1113','#2563eb','#7c3aed','#d97706','#16a34a','#0891b2','#db2777','#ea580c'];

const avatarColor = n => {
  if (!n || typeof n !== 'string') return AVATAR_COLORS[0];
  return AVATAR_COLORS[n.charCodeAt(0) % AVATAR_COLORS.length];
};

// Excel imports are stored as a JSON object in lead.notes. Keep that object
// intact and append telecaller updates as the next UPn property.
const parseLeadUpdateRecord = (lead) => {
  const record = {};
  if (lead?.notes) {
    try {
      const parsed = JSON.parse(lead.notes);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(record, parsed);
      else record['Legacy Note'] = String(lead.notes);
    } catch {
      record['Legacy Note'] = String(lead.notes);
    }
  }
  Object.entries(lead?.excelData || {}).forEach(([key,value]) => {
    if (/^UP\s*[-_ ]?\s*\d+$/i.test(key) && String(value ?? '').trim() && !String(record[key] ?? '').trim()) record[key] = value;
  });
  Object.keys(lead || {}).forEach((key) => {
    if (/^UP\s*[-_ ]?\s*\d+$/i.test(key) && lead[key] != null && String(lead[key]).trim()) record[key] = lead[key];
  });
  return record;
};

const getLeadUpdates = (lead) => Object.entries(parseLeadUpdateRecord(lead))
  .map(([label, value]) => {
    const match = label.match(/^UP\s*[-_ ]?\s*(\d+)$/i);
    return match ? { label: `UP${Number(match[1])}`, number: Number(match[1]), value: String(value ?? '') } : null;
  })
  .filter((item) => item && item.value.trim())
  .filter((item, i, rows) => rows.findIndex(row => row.number === item.number) === i)
  .sort((a, b) => b.number - a.number);

// Resolve the business Lead ID used by LeadService (not MongoDB's _id).
// Keep raw backend identifiers intact; never overwrite the original lead object.
const getBusinessLeadId = (lead) => {
  if (!lead) return '';
  // API contract: PUT /api/leads/{leadId} looks up Lead.leadId, not Mongo _id.
  const businessId = lead.businessLeadId || lead.leadId;
  if (businessId != null && String(businessId).trim()) return String(businessId).trim();
  // Safe fallback only when the API response has no business leadId.
  const fallback = lead.id || lead._id;
  const value = fallback == null ? '' : String(fallback).trim();
  return value && !/^[a-f0-9]{24}$/i.test(value) ? value : '';
};


// ─── Queue grouping ───────────────────────────────────────────────────────────
// A lead is a FOLLOW-UP only when the telecaller really scheduled one:
//   • status is Call Back / Follow-up, or
//   • the telecaller saved a follow-up note (TC_NEXT_FOLLOWUP_NOTE) with a valid date, or
//   • a valid follow-up date exists AND the lead is already past the "New" stage.
// A pre-filled Excel date on a still-New lead does NOT hide it from the New Leads tab any more.
const NEW_STAGE_STATUSES = ['', 'New', 'In Progress', 'Contacted'];
const NO_RESPONSE_STATUSES = ['No Response', 'Not Answered', 'Not answering', 'No Answer', 'No Incoming', 'Not Reachable / Out of Order'];
const DONE_STATUSES = ['Converted', 'Client', 'Not Interested', 'No Need', 'Completed', 'Not Existing', 'Demo Scheduled'];

const hasValidFollowupDate = (value) => {
  if (value == null) return false;
  const s = String(value).trim();
  if (!s || s === 'Pending' || s === '-' || s.toLowerCase() === 'null') return false;
  return !Number.isNaN(new Date(s).getTime());
};

const computeIsFollowUp = (lead) => {
  const status = (lead.status || '').trim();
  if (status === 'Call Back' || status === 'Follow-up') return true;
  // Follow-up date is optional now: a lead already marked "Interested" (without a date) stays in the
  // Follow-ups tab instead of looking like an untouched New lead.
  if (!hasValidFollowupDate(lead.tcNextRefollowupDate)) return status === 'Interested';
  const record = parseLeadUpdateRecord(lead);
  if (record.TC_NEXT_FOLLOWUP_NOTE && String(record.TC_NEXT_FOLLOWUP_NOTE).trim()) return true;
  return !NEW_STAGE_STATUSES.includes(status);
};

const getQueueGroup = (lead) => {
  if (DONE_STATUSES.includes(lead.status)) return 'Done';
  if (lead.isFollowUp) return 'Follow-ups';
  if (NO_RESPONSE_STATUSES.includes(lead.status)) return 'No Response';
  if (DONE_STATUSES.includes(lead.status)) return 'Done';
  return 'New Leads';
};

const normalizeLead = (lead) => {
  const base = {
    ...lead,
    businessLeadId: lead.leadId || lead.businessLeadId || '',
    id: lead.leadId || lead.id,
    _id: lead.id || lead._id || '',
    name: lead.name || lead.school || 'Unknown',
    mobile: lead.mobile || lead.phoneNumber || 'N/A',
    category: lead.category || 'School',
    status: lead.status || 'New',
    contactPerson: lead.contactPerson || lead.name || '',
    source: lead.source || 'Excel Import',
    location: lead.district || 'Unknown',
    district: lead.district || '',
    notes: lead.notes || '',
    prevNotes: lead.notes || '',
    assignedTo: lead.assignedTo || 'Unassigned',
    time: lead.lastContact || '',
    initials: lead.name?.split(' ').map(w => w[0]).join('') || '??',
    organization: lead.organization || lead.school || lead.name || '',
    address: lead.schoolAddress || lead.address || '',
    area: lead.area || '',
    campaign: lead.campaign || '',
    nextFollowUp: lead.tcNextRefollowupDate || '',
    nextVisit: lead.meNextVisitDate || '',
  };
  base.isFollowUp = computeIsFollowUp(base);
  return base;
};

const getReadableFollowupNote = (lead) => {
  const record = parseLeadUpdateRecord(lead);
  const dedicated = record.TC_NEXT_FOLLOWUP_NOTE || record.tcNextRefollowupNote || lead?.tcNextRefollowupNote;
  if (dedicated && String(dedicated).trim()) return String(dedicated).trim();
  return 'Follow-up scheduled';
};

const formatFollowupDate = (value) => {
  if (!value || value === 'Pending') return 'Pending';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// "24 Nov, 05:30 PM"
const fmtCallStamp = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
};

const fmtTime = s => {
  if (!s && s !== 0) return '00:00';
  const h=Math.floor(s/3600), m=Math.floor((s%3600)/60), sec=s%60;
  return h>0
    ? `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`
    : `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
};

const Avatar = ({ initials, name, size=44 }) => {
  const safeName = name || 'Unknown';
  const safeInitials = initials || safeName?.split(' ').map(w => w[0]).join('') || '??';
  return (
    <div className="cp-avatar" style={{ width:size, height:size, background:avatarColor(safeName), fontSize:size*0.36 }}>
      {safeInitials.slice(0, 2).toUpperCase()}
    </div>
  );
};

const Toast = ({ msg, type, onClose }) => (
  <div className={`cp-toast cp-toast-${type}`} onClick={onClose}>{msg}</div>
);

const StatusWarningBanner = ({ status }) => {
  const statusObj = AGENT_STATUSES[status];
  if (statusObj?.canCall) return null;
  return (
    <div className="status-warning-banner">
      <AlertTriangle size={18} />
      <span>
        You are currently <strong>{statusObj?.label || status}</strong>.
        Please change your status to <strong>Available</strong> to make or receive calls.
      </span>
    </div>
  );
};

const AgentStatusSelector = ({ status, onChange, isCallActive }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const currentStatus = AGENT_STATUSES[status] || AGENT_STATUSES['Available'];

  const handleStatusChange = (newStatus) => {
    const newStatusObj = AGENT_STATUSES[newStatus];
    if (!newStatusObj.canCall && isCallActive) {
      if (!window.confirm('You have an active call. Changing to this status will not end the current call, but you won\'t be able to make new calls. Continue?')) {
        return;
      }
    }
    onChange(newStatus);
    setIsOpen(false);
  };

  return (
    <div className="agent-status-selector" ref={dropdownRef}>
      <button
        className="agent-status-trigger"
        onClick={() => setIsOpen(!isOpen)}
        style={{ background: currentStatus.bg }}
      >
        <span className="status-label">{currentStatus.label}</span>
        <span className="status-arrow">▼</span>
      </button>
      {isOpen && (
        <div className="agent-status-dropdown">
          {Object.entries(AGENT_STATUSES).map(([key, value]) => (
            <button
              key={key}
              className={`status-option ${status === key ? 'active' : ''}`}
              onClick={() => handleStatusChange(key)}
              style={{
                background: status === key ? value.bg : 'transparent',
                borderLeft: status === key ? '3px solid #7b1113' : '3px solid transparent'
              }}
              disabled={isCallActive && !value.canCall}
            >
              <span className="status-option-label">{value.label}</span>
              {status === key && <span className="status-check">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── All phone numbers of a lead ─────────────────────────────────────────────
// A lead can carry 2-3 numbers: the primary one plus Excel columns such as
// "Phone Number (Primary)", "Phone Number (Secondary)", "Mobile 2" ... (kept in excelData).
const PHONE_KEY_RE = /(phone|mobile|\bmob\b|cell|\btel\b|whatsapp|contact|alt|number|\bnum\b|\bph\b|\bno\b)/i;
const NOT_A_PHONE_KEY_RE = /(no\s*number|not\s*exist|not\s*answer|total\s*number|number\s*of|followup|follow-up|date|status|note|address|person|name|sl\.?\s*no|pin|id)/i;
const last10 = v => String(v || '').replace(/\D/g, '').slice(-10);

const extractLeadNumbers = (lead) => {
  if (!lead) return [];
  const out = [];
  const seen = new Set();
  const add = (raw, label, person = '') => {
    // one cell may hold several numbers: "98765 43210 / 90000 11111"
    String(raw ?? '').split(/[\/,;|\n]+/).forEach(part => {
      const digits = part.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 13) return;
      if (/[A-Za-z]/.test(part.replace(/ext\.?\s*\d+/i, ''))) return;   // text cell, not a number
      const key = last10(digits);
      if (seen.has(key)) {
        if (person) {
          const existing = out.find(n => last10(n.number) === key);
          if (existing) existing.person = person;
        }
        return;
      }
      seen.add(key);
      out.push({ number: part.trim(), label, person });
    });
  };
  add(lead.mobile, 'Primary', lead.contactPerson);
  add(lead.phoneNumber, 'Phone');
  (lead.additionalMobiles || []).forEach((number, i) => add(number, `Additional ${i + 1}`));
  add(lead.mobile2, 'Secondary', lead.contactPerson2);
  add(lead.mobile3, 'Tertiary', lead.contactPerson3);
  (lead.additionalMobiles || []).forEach((item, i) => {
    add(typeof item === 'string' ? item : item?.number, typeof item === 'string' ? `Additional ${i + 1}` : (item?.label || `Additional ${i + 1}`), item?.contactPerson || '');
  });
  let fromNotes = {};
  if (typeof lead.notes === 'string' && lead.notes.trim().startsWith('{')) {
    try { const parsed = JSON.parse(lead.notes); if (parsed && typeof parsed === 'object') fromNotes = parsed; } catch { /* plain-text note */ }
  }
  const excel = { ...fromNotes, ...(lead.excelData && typeof lead.excelData === 'object' ? lead.excelData : {}) };
  Object.entries(excel).forEach(([key, value]) => {
    if (!PHONE_KEY_RE.test(key) || NOT_A_PHONE_KEY_RE.test(key)) return;
    add(value, String(key).replace(/_/g, ' ').trim());
  });
  (lead.namedContacts || []).forEach(c => add(c.number, c.label || 'Additional contact', c.contactPerson || ''));
  return out;
};

// ─── Call Initiation Modal ────────────────────────────────────────────────────
const CallInitiationModal = ({ lead, onClose, onCall, canCall }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [fullLead, setFullLead] = useState(lead);
  const [leadCalls, setLeadCallsLocal] = useState([]);
  const [selectedNumber, setSelectedNumber] = useState(lead?.mobile || '');
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneName, setPhoneName] = useState('');
  const [editingNumber, setEditingNumber] = useState(false);
  const [showPhoneEditor, setShowPhoneEditor] = useState(false);
  const [savingPhones, setSavingPhones] = useState(false);

  // The queue list leaves out excelData (speed), so load the full lead + its calls once the popup opens.
  useEffect(() => {
    let stopped = false;
    const id = getBusinessLeadId(lead);
    if (!id) return undefined;
    leadService.getLead(id)
      .then(full => { if (!stopped && full) setFullLead({ ...lead, ...full }); })
      .catch(() => {});
    callService.getByLead(id)
      .then(list => { if (!stopped && Array.isArray(list)) setLeadCallsLocal(list); })
      .catch(() => {});
    return () => { stopped = true; };
  }, [lead]);

  const availableNumbers = extractLeadNumbers(fullLead);
  const timesCalled = (num) => leadCalls.filter(c => last10(c.calledNumber) === last10(num)).length;

  const savePhoneNumbers = async (nextNumbers) => {
    const id = getBusinessLeadId(lead);
    if (!id) return alert('Lead ID is missing. Phone numbers cannot be saved.');
    const cleaned = [...new Set(nextNumbers.map(n => String(n || '').trim()).filter(Boolean))];
    if (!cleaned.length) return alert('At least one phone number is required.');
    setSavingPhones(true);
    try {
      const saved = await leadService.updatePhoneNumbers(id, cleaned);
      setFullLead(current => ({ ...current, ...saved }));
      setSelectedNumber(phoneDraft.trim() || cleaned[0]);
      setPhoneDraft('');
      setEditingNumber(false);
      setShowPhoneEditor(false);
    } catch (error) {
      alert(error?.message || 'Could not save phone numbers.');
    } finally {
      setSavingPhones(false);
    }
  };

  const addPhoneNumber = async () => {
    const number = phoneDraft.trim();
    if (!number || !phoneName.trim()) return alert('Enter the contact name and phone number.');
    setSavingPhones(true);
    try {
      const saved = await leadService.addNamedContact(getBusinessLeadId(lead), phoneName.trim(), number);
      setFullLead(current => ({ ...current, ...saved }));
      setSelectedNumber(number);
      setPhoneDraft(''); setPhoneName(''); setShowPhoneEditor(false);
    } catch (error) { alert(error?.message || 'Could not save contact.'); }
    finally { setSavingPhones(false); }
  };

  const updateSelectedNumber = () => {
    if (!phoneDraft.trim()) return;
    const next = availableNumbers.map(item =>
      last10(item.number) === last10(selectedNumber) ? phoneDraft.trim() : item.number
    );
    savePhoneNumbers(next);
  };

  // keep a valid selection once the numbers are known
  useEffect(() => {
    if (availableNumbers.length && !availableNumbers.some(n => last10(n.number) === last10(selectedNumber))) {
      setSelectedNumber(availableNumbers[0].number);
    }
  }, [availableNumbers.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="cp-call-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">📞 Initiate Call</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="call-lead-info" style={{display:'flex', alignItems:'center', gap:'16px', padding:'12px 0', borderBottom:'1px solid #f3f4f6', marginBottom:'16px'}}>
            <Avatar
              initials={lead?.initials || lead?.name?.split(' ').map(w => w[0]).join('') || '??'}
              name={lead?.name || 'Unknown'}
              size={48}
            />
            <div>
              <div className="call-lead-name" style={{fontWeight:'600', color:'#1a1a1a', fontSize:'1.1rem'}}>{lead?.name || 'Unknown'}</div>
              {lead?.contactPerson && <div className="call-contact-person" style={{color:'#6b7280', fontSize:'0.9rem'}}>Contact: {lead.contactPerson}</div>}
            </div>
          </div>

          <div className="form-group">
            <label>Select Number to Call {availableNumbers.length > 1 ? `(${availableNumbers.length} numbers)` : ''}</label>
            <select
              className="number-select"
              value={selectedNumber}
              onChange={e => setSelectedNumber(e.target.value)}
              style={{width:'100%', padding:'8px 12px', borderRadius:'8px', border:'1px solid #e5e7eb', fontSize:'0.9rem'}}
            >
              {availableNumbers.map((contact, idx) => (
                <option key={idx} value={contact.number}>
                  {contact.label}: {contact.number} {contact.person ? `(${contact.person})` : ''} — {timesCalled(contact.number) > 0 ? `called ${timesCalled(contact.number)}×` : 'not called'}
                </option>
              ))}
            </select>
            <div style={{display:'flex',gap:8,marginTop:10,flexWrap:'wrap'}}>
              <button type="button" className="btn-outline" onClick={() => { setEditingNumber(false); setPhoneDraft(''); setShowPhoneEditor(true); }} style={{padding:'7px 12px',border:'1px solid #d1d5db',borderRadius:7,background:'#fff'}}>Add Number</button>
              <button type="button" className="btn-outline" onClick={() => { setEditingNumber(true); setPhoneDraft(selectedNumber); setShowPhoneEditor(true); }} disabled={!selectedNumber} style={{padding:'7px 12px',border:'1px solid #d1d5db',borderRadius:7,background:'#fff'}}>Edit Selected</button>
            </div>
            {showPhoneEditor && (
              <div style={{display:'flex',gap:8,marginTop:10,alignItems:'center',flexWrap:'wrap'}}>
                {!editingNumber && <input value={phoneName} onChange={e=>setPhoneName(e.target.value)} placeholder="Contact name" maxLength={150} aria-label="Contact name" style={{flex:'1 1 120px',minWidth:0,padding:'9px 10px',border:'1px solid #d1d5db',borderRadius:7}}/>}
                  <input
                  type="tel"
                  value={phoneDraft}
                  onChange={e => setPhoneDraft(e.target.value)}
                  placeholder="Enter 10-digit mobile number"
                  maxLength={15}
                  style={{flex:1,minWidth:0,padding:'9px 10px',border:'1px solid #d1d5db',borderRadius:7}}
                />
                <button type="button" disabled={savingPhones || !phoneDraft.trim() || (!editingNumber && !phoneName.trim())} onClick={editingNumber ? updateSelectedNumber : addPhoneNumber} style={{padding:'9px 14px',border:0,borderRadius:7,background:'#7b1113',color:'#fff',fontWeight:600}}>
                  {savingPhones ? 'Saving…' : editingNumber ? 'Save Edit' : 'Save Number'}
                </button>
                <button type="button" onClick={() => { setPhoneDraft(''); setEditingNumber(false); setShowPhoneEditor(false); }} style={{padding:'9px 10px',border:'1px solid #d1d5db',borderRadius:7,background:'#fff'}}>Cancel</button>
              </div>
            )}
            <small style={{display:'block',marginTop:6,color:'#64748b'}}>Changes are saved to this lead and will appear in Admin and Super Admin.</small>
          </div>

          <div className="call-methods" style={{display:'flex', flexDirection:'column', gap:'10px', margin:'16px 0'}}>
            <div style={{display:'flex', alignItems:'center', gap:'12px', padding:'12px 16px', borderRadius:'10px', border:'2px solid #7b1113', background:'#fff5f5'}}>
              <PhoneCall size={20} color="#7b1113" />
              <span>Local SIM Call — sends a call request to the paired phone bridge</span>
            </div>
          </div>

          {!canCall && (
            <div className="call-blocked-warning" style={{display:'flex', alignItems:'center', gap:'10px', padding:'10px 14px', background:'#fee2e2', borderRadius:'8px', color:'#b91c1c', fontSize:'12.5px', margin:'8px 0'}}>
              <AlertTriangle size={16} />
              <span>You are currently not available to make calls. Please change your status to Available.</span>
            </div>
          )}

          <div className="call-actions" style={{display:'flex', gap:'10px', justifyContent:'flex-end', marginTop:'16px', paddingTop:'16px', borderTop:'1px solid #f3f4f6'}}>
            <button
              className={`call-initiate-btn ${!canCall ? 'disabled' : ''}`}
              onClick={async () => {
                if (!canCall) {
                  alert('Please change your status to Available to make calls.');
                  return;
                }
                setIsLoading(true);
                await onCall(selectedNumber);
                setIsLoading(false);
                onClose();
              }}
              disabled={isLoading || !canCall}
              style={{display:'flex', alignItems:'center', gap:'8px', padding:'10px 24px', background: !canCall ? '#ccc' : '#7b1113', color:'white', border:'none', borderRadius:'8px', fontWeight:'600', cursor: !canCall ? 'not-allowed' : 'pointer', opacity: !canCall ? '0.6' : '1'}}
            >
              {isLoading ? (
                <>
                  <Loader size={18} className="spinning" />
                  Connecting...
                </>
              ) : (
                <>
                  <PhoneCall size={18} />
                  Call Now
                </>
              )}
            </button>
            <button className="btn-outline" onClick={onClose} style={{padding:'10px 24px', borderRadius:'8px', border:'1px solid #e5e7eb', background:'transparent', color:'#1a1a1a', cursor:'pointer'}}>Cancel</button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Outcome Modal ────────────────────────────────────────────────────────────
const OutcomeModal = ({ lead, onClose, onSave, loading }) => {
  const [outcome, setOutcome] = useState('Interested');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [selectedCategories, setSelectedCategories] = useState([]);
  const categories = ['School', 'College', 'Both'];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="cp-outcome-modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">📊 Update Call Outcome</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="outcome-lead" style={{display:'flex', justifyContent:'space-between', padding:'10px 0', marginBottom:'16px', borderBottom:'1px solid #f3f4f6', color:'#1a1a1a', fontWeight:'500'}}>
            <span>{lead?.name || 'Unknown'}</span>
            <span className="outcome-number" style={{color:'#6b7280', fontWeight:'400'}}>{lead?.mobile || 'No number'}</span>
          </div>
          <div className="form-group">
            <label>Call Outcome</label>
            <select
              value={outcome}
              onChange={e=>setOutcome(e.target.value)}
              style={{width:'100%', padding:'8px 12px', borderRadius:'8px', border:'1px solid #e5e7eb', fontSize:'0.9rem'}}
              disabled={loading}
            >
              {CALL_OUTCOMES.map(o => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
          {(outcome === 'Interested' || outcome === 'Converted') && (
            <div className="form-group">
              <label>Interested In</label>
              <div className="product-tags" style={{display:'flex', flexWrap:'wrap', gap:'6px'}}>
                {categories.map(c => (
                  <button
                    key={c}
                    className={`product-tag ${selectedCategories.includes(c) ? 'selected' : ''}`}
                    onClick={() => setSelectedCategories(prev =>
                      prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]
                    )}
                    style={{padding:'4px 12px', borderRadius:'16px', border:`1px solid ${selectedCategories.includes(c) ? '#7b1113' : '#e5e7eb'}`, background: selectedCategories.includes(c) ? '#fff5f5' : '#fafafa', color: selectedCategories.includes(c) ? '#7b1113' : '#1a1a1a', fontSize:'0.8rem', cursor:'pointer'}}
                    disabled={loading}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="form-group">
            <label>Next Follow-up Date & Time (optional)</label>
            <input type="datetime-local" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} disabled={loading} style={{width:'100%',padding:'8px 12px',borderRadius:'8px',border:'1px solid #e5e7eb'}} />
          </div>
          <div className="form-group">
            <label>Follow-up Note (optional)</label>
            <textarea rows={2} value={followUpNote} onChange={e => setFollowUpNote(e.target.value)} disabled={loading} placeholder="What should the telecaller follow up about?" /> 
          </div>
          <div className="form-actions" style={{display:'flex', gap:'10px', justifyContent:'flex-end', marginTop:'16px', paddingTop:'16px', borderTop:'1px solid #f3f4f6'}}>
            <button className="btn-outline" onClick={onClose} disabled={loading} style={{padding:'8px 20px', borderRadius:'8px', border:'1px solid #e5e7eb', background:'transparent', color:'#1a1a1a', cursor:'pointer'}}>Cancel</button>
            <button
              className="btn-primary"
              onClick={() => { onSave({ outcome, followUpDate, followUpNote, selectedCategories }); }}
              disabled={loading}
              style={{padding:'8px 20px', borderRadius:'8px', border:'none', background:'#7b1113', color:'white', cursor:'pointer', fontWeight:'500'}}
            >
              {loading ? 'Saving...' : 'Save Outcome'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Main Component ────────────────────────────────────────────────────────────
// ─── Dialpad / Keyboard Modal ─────────────────────────────────────────────────
// Lets the telecaller dial ANY number: tap the keypad, type on the physical
// keyboard, or paste. Press Enter (or the Call button) to place the call.
// Dialpad number that is not a lead yet: collect the client details and save it as a new lead.
const NewContactForm = ({ number, districts, defaultDistrict, onSave }) => {
  const [organization, setOrganization] = useState('');
  const [clientName, setClientName] = useState('');
  const [picked, setPicked] = useState('');
  const [saving, setSaving] = useState(false);
  const district = picked || defaultDistrict || districts[0]?.name || '';
  const ready = (organization.trim() || clientName.trim()) && district && !saving;

  const submit = async () => {
    setSaving(true);
    try {
      await onSave({ organization: organization.trim(), clientName: clientName.trim(), district });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ marginTop: 8, color: '#374151' }}>
      <div className="ref-form-group"><label>Organisation / School Name</label><input id="new-contact-org" type="text" maxLength={200} value={organization} onChange={e => setOrganization(e.target.value)} placeholder="Organisation name" style={{ width: '100%', boxSizing: 'border-box', padding: 8 }} /></div>
      <div className="ref-form-group"><label>Client Name</label><input id="new-contact-name" type="text" maxLength={100} value={clientName} onChange={e => setClientName(e.target.value)} placeholder="Contact person" style={{ width: '100%', boxSizing: 'border-box', padding: 8 }} /></div>
      <div className="ref-form-group"><label>District</label><select id="new-contact-district" value={district} onChange={e => setPicked(e.target.value)}>{districts.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}</select></div>
      {districts.length === 0 && <p style={{ color: '#b91c1c', margin: '0 0 8px' }}>No district is assigned to you. Ask the admin to assign one, then you can save new leads.</p>}
      <button type="button" id="new-contact-save" onClick={submit} disabled={!ready} style={{ width: '100%', padding: 10, border: 'none', borderRadius: 8, fontWeight: 700, color: '#fff', background: ready ? '#7b1113' : '#cbd5e1', cursor: ready ? 'pointer' : 'not-allowed' }}>
        {saving ? 'Saving...' : `Save ${number} as New Lead`}
      </button>
    </div>
  );
};

const DialpadModal = ({ onClose, onDial, canCall, busy }) => {
  const [num, setNum] = useState('');
  const inputRef = useRef(null);
  const keys = [
    ['1',''],['2','ABC'],['3','DEF'],['4','GHI'],['5','JKL'],['6','MNO'],
    ['7','PQRS'],['8','TUV'],['9','WXYZ'],['*',''],['0','+'],['#',''],
  ];

  useEffect(() => { inputRef.current?.focus(); }, []);

  // keep only characters a phone number can contain
  const clean = (v) => String(v || '').replace(/[^0-9+*#]/g, '');
  const digitCount = num.replace(/\D/g, '').length;
  const valid = digitCount >= 5;

  const submit = () => {
    if (!canCall || busy || !valid) return;
    onDial(num);
  };

  const press = (k) => { setNum(n => n + k); inputRef.current?.focus(); };

  return (
    <div
      onClick={onClose}
      style={{position:'fixed',inset:0,background:'rgba(0,0,0,.45)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:9999}}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{background:'#fff',borderRadius:16,width:320,maxWidth:'92vw',padding:20,boxShadow:'0 20px 50px rgba(0,0,0,.25)'}}
      >
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}>
          <strong style={{fontSize:16}}>⌨ Dial a Number</strong>
          <button onClick={onClose} style={{border:'none',background:'transparent',fontSize:18,cursor:'pointer'}}>✕</button>
        </div>

        <input
          ref={inputRef}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          value={num}
          placeholder="Type or paste number"
          onChange={e => setNum(clean(e.target.value))}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); submit(); }
            if (e.key === 'Escape') onClose();
          }}
          style={{width:'100%',boxSizing:'border-box',padding:'12px 14px',fontSize:22,letterSpacing:1,textAlign:'center',border:'1px solid #e5e7eb',borderRadius:10,marginBottom:12}}
        />

        <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
          {keys.map(([k, sub]) => (
            <button
              key={k}
              onClick={() => press(k)}
              style={{padding:'10px 0',border:'1px solid #e5e7eb',borderRadius:10,background:'#f9fafb',cursor:'pointer',fontSize:20,fontWeight:600,lineHeight:1.1}}
            >
              {k}
              <div style={{fontSize:9,color:'#9ca3af',fontWeight:500,minHeight:11}}>{sub}</div>
            </button>
          ))}
        </div>

        <div style={{display:'flex',gap:8,marginTop:12}}>
          <button
            onClick={() => setNum(n => n.slice(0, -1))}
            onDoubleClick={() => setNum('')}
            title="Backspace (double-click to clear)"
            style={{flex:'0 0 64px',padding:'12px 0',border:'1px solid #e5e7eb',borderRadius:10,background:'#fff',cursor:'pointer',fontSize:18}}
          >⌫</button>
          <button
            onClick={submit}
            disabled={!canCall || busy || !valid}
            style={{flex:1,padding:'12px 0',border:'none',borderRadius:10,fontWeight:700,fontSize:15,color:'#fff',
              background: (!canCall || busy || !valid) ? '#cbd5e1' : '#7b1113',
              cursor: (!canCall || busy || !valid) ? 'not-allowed' : 'pointer'}}
          >📞 Call</button>
        </div>

        {!canCall && <p style={{color:'#b91c1c',fontSize:12,margin:'10px 0 0'}}>Status must be Available to make calls.</p>}
        {busy && <p style={{color:'#b45309',fontSize:12,margin:'10px 0 0'}}>A call is already in progress. End it first.</p>}
      </div>
    </div>
  );
};

const CallPanel = ({ onNavigate, isMobile = false, navigationState = null }) => {
  const { user } = useAuth();
  const [queue, setQueue] = useState([]);
  const [activeLead, setActiveLead] = useState(null);
  const lastLeadRef = useRef(null);                      // last lead the telecaller worked on (used if the selection is cleared)
  const [savingUpdate, setSavingUpdate] = useState(false);
  useEffect(() => { if (activeLead) lastLeadRef.current = activeLead; }, [activeLead]);
  const updateLead = activeLead || lastLeadRef.current;  // lead that the Updates tab works on
  const [callState, setCallState] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [lastCallDuration, setLastCallDuration] = useState(0);
  const [detailTab, setDetailTab] = useState('Customer Details');
  const [outcome, setOutcome] = useState('Interested');
  const [interestedIn, setInterestedIn] = useState(['School']);
  const [sentiment, setSentiment] = useState('Positive');
  const [followUpDate, setFollowUpDate] = useState('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [notes, setNotes] = useState('');
  const [voiceLanguage, setVoiceLanguage] = useState('ta-IN');
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef(null);
  const [autoNext, setAutoNext] = useState(() => {
    try { return localStorage.getItem('callpanel-auto-next') !== 'off'; } catch { return true; }
  });
  const toggleAutoNext = (on) => {
    setAutoNext(on);
    try { localStorage.setItem('callpanel-auto-next', on ? 'on' : 'off'); } catch { /* ignore */ }
  };
  const [agentStatus, setAgentStatus] = useState('Available');
  const [queueSearch, setQueueSearch] = useState('');
  const [queueSegment, setQueueSegment] = useState('All Leads');
  // District filter: telecaller picks which of their assigned districts to work on.
  const [myDistricts, setMyDistricts] = useState([]);              // [{ name, leadCount }]
  const [selectedDistricts, setSelectedDistricts] = useState(() => {
    try { return JSON.parse(localStorage.getItem('callpanel-districts') || '[]'); } catch { return []; }
  });                                                              // [] = all assigned districts
  const [leadCalls, setLeadCalls] = useState([]);                  // every call made to the active lead
  const [activeNumbers, setActiveNumbers] = useState([]);          // every phone number of the active lead
  const [callStats, setCallStats] = useState(null);
  const [statsError, setStatsError] = useState('');
  const [statsUpdated, setStatsUpdated] = useState(null);
  const statsBusy = useRef(null);
  const [statsFilter, setStatsFilter] = useState(DEFAULT_FILTER);   // Today | Week | Month | Year | picked date
  const statsFilterRef = useRef(DEFAULT_FILTER);
  const statsSeqRef = useRef(0);
  const [toast, setToast] = useState(null);
  const [showCallInit, setShowCallInit] = useState(false);
  const [showDialpad, setShowDialpad] = useState(false);
  const [dialedNumber, setDialedNumber] = useState('');   // number typed on the dialpad (manual call)
  const manualCallRef = useRef('');                      // non-empty while a manual dialpad call is in flight
  const dialpadCallRef = useRef(null);                   // the saved DB record of the last call
  const [dialpadCall, setDialpadCall] = useState(null);  // same, for the UI
  const [showOutcome, setShowOutcome] = useState(false);
  const [callHistory, setCallHistory] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [leadStatus, setLeadStatus] = useState('New');
  const [idleCountdown, setIdleCountdown] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isCallActive, setIsCallActive] = useState(false);
  const [savingOutcome, setSavingOutcome] = useState(false);
  const dispositionRef = useRef(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const contactLeadId = getBusinessLeadId(activeLead);
  useEffect(() => {
    setContactOpen(false); setContactName(''); setContactNumber('');
    if (recognitionRef.current) {
      const r = recognitionRef.current;
      recognitionRef.current = null;
      try { r.abort(); } catch { /* already stopped */ }
    }
    setIsListening(false); setInterimTranscript('');
  }, [contactLeadId]);

  const [endedLeadId, setEndedLeadId] = useState(null);
  const [activityHistory, setActivityHistory] = useState([]);
  const [currentCallId, setCurrentCallId] = useState(null);
  const dialRequestRef = useRef(false);
  const [recoveredCall, setRecoveredCall] = useState(null);
  const [endingRecovered, setEndingRecovered] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [callConnectionLost, setCallConnectionLost] = useState(false);
  const recoveryRequestRef = useRef(false);

  const [isMuted, setIsMuted] = useState(false);
  const [controlBusy, setControlBusy] = useState(false);

  const timerRef = useRef(null);
  const idleRef = useRef(null);

  const canAgentCall = useCallback(() => {
    const statusObj = AGENT_STATUSES[agentStatus];
    return statusObj?.canCall || false;
  }, [agentStatus]);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3200);
  };

  // ── Local SIM call status ──────────────────────────────────────────────────
  // The backend is the single source of truth. We ask it for the status of OUR call
  // every second (works through ngrok/proxies; no websocket subscription needed).
  const wasConnectedRef = useRef(false);
  const lastSeenStatusRef = useRef('');
  const applyStatusRef = useRef(() => {});

  applyStatusRef.current = (cmd) => {
    if (!cmd || !cmd.status) return;
    const st = String(cmd.status).toUpperCase();
    setCallConnectionLost(cmd.recoveryRequired === true);
    const leadName = manualCallRef.current || activeLead?.name || 'Lead';
    const duration = Number(cmd.duration) || 0;
    const changed = lastSeenStatusRef.current !== st;
    lastSeenStatusRef.current = st;
    if (typeof cmd.muted === 'boolean') setIsMuted(cmd.muted);

    if (st === 'PENDING' || st === 'DISPATCHED') {
      setCallState('connecting');
      setIsCallActive(false);
      return;
    }

    if (st === 'RINGING') {
      setCallState(prev => (prev === 'connected' || prev === 'muted' || prev === 'onhold') ? prev : 'ringing');
      setIsCallActive(true);
      if (changed) showToast(`Phone is dialing ${leadName}...`, 'info');
      return;
    }

    if (st === 'CONNECTED') {
      wasConnectedRef.current = true;
      // the server counts the talk time (hold excluded); sync the timer with it on every poll
      if (Number.isFinite(duration)) setElapsed(duration);
      setCallState('connected');
      setIsCallActive(true);
      if (changed) showToast(`Call connected with ${leadName}.`, 'success');
      return;
    }

    if (st === 'ON_HOLD') {
      wasConnectedRef.current = true;
      if (Number.isFinite(duration)) setElapsed(duration);
      setCallState('onhold');
      setIsCallActive(true);
      if (changed) showToast('Phone call is on hold. Talk-time timer paused.', 'info');
      return;
    }

    // Final states: COMPLETED, NO_ANSWER, BUSY, REJECTED, FAILED, CANCELLED
    // talk time > 0 means the client answered, even if the CONNECTED status was never seen by this page
    const answered = cmd.durationExact === true ? duration > 0 : (cmd.answered === true || duration > 0 || wasConnectedRef.current);
    // final talk time: server value first, then the on-screen timer as a fallback
    const finalDuration = Math.max(0, Number(cmd.duration ?? 0) || 0);
    setCallState('idle');
    setIsCallActive(false);
    setLastCallDuration(finalDuration);
    setElapsed(0);
    setCurrentCallId(null);
    wasConnectedRef.current = false;

    // Call finished: write its final status and duration to MongoDB.
    const dp = dialpadCallRef.current;
    if (dp && !dp.finished) {
      dp.finished = true;
      const finalData = {
        callStatus: st === 'INTERRUPTED' ? (answered ? 'interrupted_answered' : 'interrupted') : answered ? 'ended' : st === 'COMPLETED' ? 'no_answer' : st.toLowerCase(),
        duration: answered ? finalDuration : 0,
        endedAt: new Date().toISOString(),
      };
      dp.finalData = finalData;
      dp.saved
        .then(id => (id ? callService.update(id, finalData) : null))
        .then(() => Promise.all([loadCallHistory(), loadCallStats()]))
        .catch(error => showToast(`Call history could not be updated: ${error.message}`, 'error'));
    }

    // A manual dialpad call is not tied to the selected lead.
    if (activeLead && !manualCallRef.current) setEndedLeadId(activeLead.id || activeLead._id);
    manualCallRef.current = '';

    // Refresh authoritative counters; do not guess or double-count a call already in live stats.
    loadCallStats();
    loadCallHistory();

    // the phone sends its exact call-log duration a few seconds after the call (up to ~15 s on some
    // phones): refresh again so TOTAL / ANSWERED / NOT ANSWERING / TALK TIME show the final values
    setTimeout(() => { loadCallHistory(); loadCallStats(); }, 6000);
    setTimeout(() => { loadCallHistory(); loadCallStats(); }, 20000);

    if (st === 'INTERRUPTED') showToast('Call recovered. Talk time may be incomplete until the phone log arrives.', 'info');
    else if (st === 'COMPLETED') showToast('Call ended.', 'info');
    else if (st === 'NO_ANSWER') showToast('No answer.', 'info');
    else if (st === 'BUSY') showToast('Number is busy.', 'info');
    else if (st === 'REJECTED') showToast('Call was rejected.', 'info');
    else if (st === 'CANCELLED' && /^Cancelled before/i.test(cmd.message || '')) showToast('Call cancelled.', 'info');
    else showToast(cmd.message || 'Call could not be placed.', 'error');
  };

  const callInFlight = callState !== 'idle' || !!recoveredCall;
  useEffect(() => { if (callState === 'idle') setIsMuted(false); }, [callState]);
  useEffect(() => {
    if (!currentCallId || !callInFlight) return undefined;

    let stopped = false;
    let failures = 0;
    let timer;
    const callId = currentCallId;

    const tick = async () => {
      try {
        const cmd = await localSimCallService.getCall(callId);
        failures = 0;
        if (!stopped && !recoveryRequestRef.current) applyStatusRef.current(cmd);
      } catch (error) {
        failures += 1;
        // 404 = the server forgot the call (restart / expiry): do not leave the UI stuck.
        if (!stopped && /not found/i.test(error.message || '')) {
          applyStatusRef.current({ status: 'FAILED', message: 'The call request was lost. Please call again.' });
        } else if (!stopped && failures === 6) {
          showToast('Lost contact with the CRM server while checking the call.', 'error');
        }
      } finally {
        if (!stopped) timer = setTimeout(tick, 1000);
      }
    };

    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [currentCallId, callInFlight]);

  // On reload / navigation, the server may still have an outgoing command.
  // Keep its actual identity separate from the selected lead and never redial automatically.
  useEffect(() => {
    if (currentCallId || callState !== 'idle') return undefined;
    let alive = true, timer;
    const poll = async () => {
      try {
        if (!dialRequestRef.current && !recoveryRequestRef.current) {
          const cmd = await localSimCallService.activeOutgoing();
          if (alive && !dialRequestRef.current && !recoveryRequestRef.current) {
            setRecoveredCall(cmd?.requestId ? cmd : null);
            if (!cmd?.requestId) setRecoveryError('');
          }
        }
      } catch (error) {
        // Keep the last confirmed active call visible if the network fails.
        if (alive && error.status !== 404) setRecoveryError('Could not check the existing call. Retry when your companion is connected.');
      } finally { if (alive) timer = setTimeout(poll, 3000); }
    };
    poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [currentCallId, callState]);

  const endRecoveredCall = async () => {
    if (!recoveredCall?.requestId || recoveryRequestRef.current) return;
    const id = recoveredCall.requestId;
    recoveryRequestRef.current = true;
    setEndingRecovered(true);
    setRecoveryError('');
    try {
      const result = await localSimCallService.hangup(id);
      if (['CANCELLED','COMPLETED','NO_ANSWER','BUSY','REJECTED','FAILED','INTERRUPTED'].includes(String(result?.status).toUpperCase())) {
        setRecoveredCall(null);
        showToast('Previous call is no longer active.', 'success');
        loadCallHistory(); loadCallStats();
      } else {
        // A HANGUP acknowledgement is not a confirmed telephone disconnection.
        setRecoveredCall(prev => prev?.requestId === id ? { ...prev, ...result } : prev);
        setRecoveryError('End request sent. Waiting for phone confirmation. If needed, end the call on the phone and retry.');
      }
    } catch (error) {
      setRecoveryError(error.message || 'Could not end the previous call.');
    } finally {
      recoveryRequestRef.current = false;
      setEndingRecovered(false);
    }
  };

  const confirmPhoneEnded = async (id, isCurrent = false) => {
    if (!id || recoveryRequestRef.current) return;
    if (!window.confirm('Check the phone now. Is the call completely ended, with no call ringing, connected or on hold? Only confirm if the phone is idle.')) return;
    recoveryRequestRef.current = true;
    setEndingRecovered(true);
    setRecoveryError('');
    try {
      const result = await localSimCallService.recoverEnded(id);
      if (!['CANCELLED','COMPLETED','NO_ANSWER','BUSY','REJECTED','FAILED','INTERRUPTED'].includes(String(result?.status).toUpperCase()))
        throw new Error('Call is still active. Please check the phone.');
      if (isCurrent) applyStatusRef.current(result);
      else setRecoveredCall(prev => prev?.requestId === id ? null : prev);
      showToast('Previous call cleared. You can dial again.', 'success');
      loadCallHistory(); loadCallStats();
    } catch (error) {
      const msg = error.message || 'Could not recover the previous call.';
      setRecoveryError(msg);
      showToast(msg, 'error');
    } finally {
      recoveryRequestRef.current = false;
      setEndingRecovered(false);
    }
  };

  // ── Is MY Windows companion online and my phone connected? ─────────────────
  const [incomingLive, setIncomingLive] = useState(null);
  useEffect(() => {
    let alive = true, timeout;
    async function pollIncoming() {
      try {
        const data = await localSimCallService.activeIncoming();
        if (alive) setIncomingLive(data?.requestId ? data : null);
      } catch (_) { if (alive) setIncomingLive(null); }
      finally { if (alive) timeout = setTimeout(pollIncoming, 1000); }
    }
    pollIncoming();
    return () => { alive = false; clearTimeout(timeout); };
  }, []);
  const [bridgeHealth, setBridgeHealth] = useState({ state: 'UNKNOWN', message: '' });
  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const h = await localSimCallService.companionStatus();
        if (!stopped) setBridgeHealth(h);
      } catch {
        if (!stopped) setBridgeHealth({ state: 'UNKNOWN', message: 'Could not check the phone bridge.' });
      }
    };
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 8000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  const clearDialpadCall = () => {
    // keep it while the call is still running, so the final status can be saved
    if (dialpadCallRef.current && !dialpadCallRef.current.finished) return;
    dialpadCallRef.current = null;
    setDialpadCall(null);
  };

  const saveNamedContact = async (event) => {
    event.preventDefault();
    if (!contactLeadId || savingContact || !contactName.trim() || !contactNumber.trim()) return;
    const id = contactLeadId;
    setSavingContact(true);
    try {
      const saved = await leadService.addNamedContact(id, contactName.trim(), contactNumber.trim());
      updatePanelLead(id, saved);
      if (getBusinessLeadId(activeLeadRef.current) === id) {
        setActiveNumbers(extractLeadNumbers(saved));
        setContactName(''); setContactNumber(''); setContactOpen(false);
      }
      showToast('Contact saved to this school.', 'success');
    } catch (e) { showToast(e.message || 'Could not save contact.', 'error'); }
    finally { setSavingContact(false); }
  };

  function updatePanelLead(id, raw) {
    const current = activeLeadRef.current;
    const updated = normalizeLead({ ...(getBusinessLeadId(current) === id ? current : {}), ...raw });
    if (getBusinessLeadId(current) === id) {
      activeLeadRef.current = updated;
      setActiveLead(updated);
      setLeadStatus(updated.status);
      setActiveNumbers(extractLeadNumbers(updated));
    }
    setQueue(rows => rows.map(l => getBusinessLeadId(l) === id ? normalizeLead({ ...l, ...raw }) : l));
    invalidate('callpanel-leads:');
    window.dispatchEvent(new Event('crm-lead-changed'));
    return updated;
  }

  // The call already has a DB record: add the outcome to it instead of creating a second one.
  const saveCallRecord = async (leadId, callData) => {
    const dp = dialpadCallRef.current;
    const id = dp && dp.leadId === leadId ? await dp.saved : null;
    const fingerprint = JSON.stringify([leadId, id, callData.outcome, callData.notes, callData.followUpDate, callData.followUpNote, callData.sentiment, callData.interestedIn]);
    if (dispositionRef.current?.fingerprint !== fingerprint)
      dispositionRef.current = { fingerprint, id: crypto.randomUUID() };
    callData = { ...callData, dispositionId: dispositionRef.current.id };
    // No call was just made for this lead: keep the update in history, but it is not a call
    // and must not add talk time.
    if (!id && dp?.leadId === leadId && dp.base?.requestId)
      return callService.create({ ...dp.base, ...callData, ...dp.finalData, requestId: dp.base.requestId, dispositionId: callData.dispositionId });
    if (!id) return callService.create({ ...callData, callStatus: 'outcome_only', duration: 0, startedAt: callData.endedAt });
    const { duration, startedAt, endedAt, callStatus, calledNumber, ...outcomeData } = callData;
    return callService.update(id, outcomeData);
  };

  // Disposition of a dialpad call whose number does not belong to any lead.
  const saveDialpadOutcome = async (dp) => {
    if (followUpDate || followUpNote.trim()) {
      showToast('To save a follow-up, first add the organisation / client name above and save the number as a new lead.', 'error');
      return;
    }
    setSavingOutcome(true);
    try {
      const outcomeData = { outcome, sentiment, interestedIn, notes: notes.trim() };
      const id = await dp.saved;
      if (id) await callService.update(id, outcomeData);
      else await callService.create({ ...dp.base, ...(dp.finalData || { callStatus: 'ended' }), ...outcomeData });
      await Promise.all([loadCallHistory(), loadCallStats()]);
      clearDialpadCall();
      setNotes('');
      showToast(`Outcome saved for ${dp.number}.`, 'success');
    } catch (error) {
      console.error('Failed to save dialpad outcome:', error);
      showToast(`Save failed: ${error?.message || 'Please try again.'}`, 'error');
    } finally {
      setSavingOutcome(false);
    }
  };

  // Save an unknown dialpad number as a lead (or reuse the lead that already has it) and
  // attach its calls to it, so updates, follow-ups and history work like any other lead.
  const handleSaveNewContact = async ({ organization, clientName, district }) => {
    const dp = dialpadCallRef.current;
    if (!dp || dp.leadId) return;
    const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
    const wanted = last10(dp.number);
    // what the telecaller has already typed must survive selecting the new lead
    const typed = { outcome, followUpDate, followUpNote, notes };
    try {
      const found = await leadService.getLeads(0, 20, wanted);
      let raw = (found?.content || []).find(l => [l.mobile, l.phoneNumber].some(v => last10(v) === wanted));
      const existed = !!raw;
      if (!raw) {
        raw = await leadService.createLead({
          name: clientName || organization,
          school: organization,
          mobile: dp.number,
          district,
          category: 'School',
          status: 'New',
          source: 'Telecaller Dialpad',
          assignedTo: user?.username || '',
        });
      }
      const lead = normalizeLead(raw);
      const leadId = getBusinessLeadId(lead);
      if (!leadId) throw new Error('The server did not return a Lead ID');

      invalidate('callpanel-leads:');
      setQueue(current => [lead, ...current.filter(l => getBusinessLeadId(l) !== leadId)]);
      setQueueSegment(getQueueGroup(lead));
      selectLeadForPanel(lead);
      setOutcome(typed.outcome);
      setFollowUpDate(typed.followUpDate);
      setFollowUpNote(typed.followUpNote);
      setNotes(typed.notes);

      // From here on the current call belongs to this lead.
      dp.leadId = leadId;
      dialpadCallRef.current = dp;
      setDialpadCall({ number: dp.number, leadId });

      const link = { leadId, leadName: lead.name, contactPerson: clientName || lead.contactPerson };
      try {
        const currentId = await dp.saved;
        const mine = await callService.getMyCalls();
        const ids = new Set((mine || [])
          .filter(c => !c.leadId && last10(c.calledNumber || c.leadMobile) === wanted)
          .map(c => c.id));
        if (currentId) ids.add(currentId);
        await Promise.all([...ids].map(id => callService.update(id, link)));
      } catch (error) {
        console.error('Failed to link calls to the new lead:', error);
        showToast(`Lead saved, but its call history could not be linked: ${error.message}`, 'error');
        return;
      }
      await loadCallHistory();
      showToast(existed ? `This number already belongs to ${lead.name}. Call linked to it.` : `${lead.name} saved as a new lead.`, 'success');
    } catch (error) {
      console.error('Failed to save new contact:', error);
      showToast(`Could not save the new lead: ${error.message}`, 'error');
    }
  };

  const handleSaveOutcome = async (data) => {
    if (!activeLead) { showToast('Select a lead first.', 'error'); return; }
    const {
      outcome: selectedOutcome,
      followUpDate: selectedFollowUpDate,
      followUpNote: selectedFollowUpNote,
      selectedCategories
    } = data;

    // Follow-up is optional; if a date is given it must be valid and in the future.
    if (selectedFollowUpDate) {
      const followupAt = new Date(selectedFollowUpDate);
      if (Number.isNaN(followupAt.getTime()) || followupAt.getTime() <= Date.now()) {
        showToast('Please select a valid future follow-up date and time.', 'error');
        return;
      }
    }

    const businessLeadId = getBusinessLeadId(activeLead);
    if (!businessLeadId) {
      showToast('Business Lead ID is missing. Refresh the lead list and try again.', 'error');
      return;
    }

    setSavingOutcome(true);
    try {
      const durationSeconds = Math.max(0, Number(lastCallDuration || elapsed || 0));
      const endedAt = new Date();
      const callData = {
        leadId: businessLeadId,
        leadName: activeLead.name || activeLead.school || '',
        leadMobile: activeLead.mobile || activeLead.phoneNumber || '',
        contactPerson: activeLead.contactPerson || '',
        category: activeLead.category || 'School',
        calledNumber: lastDialedRef.current || activeLead.mobile || activeLead.phoneNumber || '',
        callMethod: 'local_sim',
        callStatus: 'ended',
        outcome: selectedOutcome,
        notes: notes.trim(),
        followUpDate: selectedFollowUpDate || '',
        followUpNote: selectedFollowUpNote?.trim() || '',
        duration: durationSeconds,
        interestedIn: selectedCategories || [],
        agentUsername: user?.username || 'admin',
        agentName: user?.fullName || user?.name || 'Admin',
        startedAt: new Date(endedAt.getTime() - durationSeconds * 1000).toISOString(),
        endedAt: endedAt.toISOString(),
      };

      await saveCallRecord(businessLeadId, callData);
      updatePanelLead(businessLeadId, await leadService.getLead(businessLeadId));
      dispositionRef.current = null;
      clearDialpadCall();
      setNotes('');
      await Promise.all([loadCallHistory(), loadCallStats(), loadLeads(true)]);
      showToast(`Outcome and next follow-up saved: ${selectedOutcome}`, 'success');
      setShowOutcome(false);
    } catch (error) {
      console.error('Failed to save outcome:', error);
      showToast(`Outcome could not be saved: ${error?.message || 'Please try again.'}`, 'error');
    } finally {
      setSavingOutcome(false);
    }
  };

  // Refs let loadLeads keep a STABLE identity (the old version depended on `activeLead`,
  // so every lead click / first load re-created it and re-fired the 500-lead download).
  const activeLeadRef = useRef(null);
  const queueLenRef = useRef(0);
  const districtKeyRef = useRef('ALL');
  const lastDialedRef = useRef('');   // the exact number the telecaller dialled for the current lead
  const selectedDistrictsRef = useRef([]);
  const queueRequestRef = useRef(0);
  useEffect(() => { activeLeadRef.current = activeLead; }, [activeLead]);

  // keep the selected lead visible in the queue (e.g. after auto-advancing to the next lead)
  useEffect(() => {
    document.querySelector('.ref-lead-row.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeLead?.id]);

  // remember the lead being worked on, so the panel can reopen it after the telecaller visits another page
  useEffect(() => {
    if (!activeLead) return;
    const id = getBusinessLeadId(activeLead) || activeLead.id;
    if (!id) return;
    try { sessionStorage.setItem('callpanel-last-lead', String(id)); } catch { /* ignore */ }
  }, [activeLead]);

  const applyLeadsResponse = useCallback((response) => {
    if (!response || !Array.isArray(response.content)) return;
    // Safety net: even if the server returns more, show ONLY the chosen district(s).
    const chosen = selectedDistrictsRef.current.map(d => d.trim().toLowerCase());
    const leads = response.content
      .map(normalizeLead)
      .filter(l => chosen.length === 0 || chosen.includes(String(l.district || '').trim().toLowerCase()));
    queueLenRef.current = leads.length;
    setQueue(leads);
    setFollowUps(leads.filter(l => l.isFollowUp).map(l => ({
      id: getBusinessLeadId(l) || l._id || l.id,
      lead: l.name,
      date: formatFollowupDate(l.nextFollowUp || l.nextVisit || 'Pending'),
      time: '',
      type: l.status === 'Call Back' ? 'Call Back' : 'Follow-up',
      note: getReadableFollowupNote(l),
      status: l.status || 'Pending',
    })));

    // Coming back to the Call Panel (e.g. after creating / sending a quotation or agreement):
    // reopen the lead the telecaller was working on instead of jumping to the first lead.
    let restored = null;
    if (leads.length > 0 && (!activeLeadRef.current || !leads.some(l => getBusinessLeadId(l) === getBusinessLeadId(activeLeadRef.current)))) {
      let savedId = '';
      try { savedId = sessionStorage.getItem('callpanel-last-lead') || ''; } catch { /* ignore */ }
      if (savedId) restored = leads.find(l => String(getBusinessLeadId(l) || l.id) === savedId) || null;
      const first = restored || leads[0];
      activeLeadRef.current = first;
      setActiveLead(first);
      setLeadStatus(first.status || 'New');
    }

  }, []);

  // force=true -> skip the 15s cache (used after saving an outcome / pressing refresh).
  // Cached leads are painted instantly; fresh leads replace them when they arrive.
  selectedDistrictsRef.current = selectedDistricts;

  const loadLeads = useCallback(async () => {
    const request = ++queueRequestRef.current;
    try {
      if (queueLenRef.current === 0) setLoading(true);
      const districtKey = [...selectedDistricts].sort().join('|') || 'ALL';
      districtKeyRef.current = districtKey;
      const content = await readOrderedLeadQueue(
        page => leadService.getLeads(page, 500, '', '', '', '', selectedDistricts),
        () => request === queueRequestRef.current && districtKeyRef.current === districtKey
      );
      if (content !== null) applyLeadsResponse({ content });
    } catch (error) {
      if (request === queueRequestRef.current) showToast('Failed to load leads: ' + error.message, 'error');
    } finally { if (request === queueRequestRef.current) setLoading(false); }
  }, [applyLeadsResponse, selectedDistricts]);

  const loadCallHistory = useCallback(async () => {
    try {
      const calls = await callService.getMyCalls();
      if (calls && Array.isArray(calls)) {
        setCallHistory(calls.filter(call => String(call.callStatus || '').toLowerCase() !== 'outcome_only').map(call => ({
          id: call.id || `call-${Math.random().toString(36).substr(2, 9)}`,
          leadId: call.leadId || '',
          name: call.leadName || call.contactPerson || (call.direction === 'incoming' ? 'Incoming caller' : 'Unknown'),
          mobile: call.leadMobile || '',
          number: call.calledNumber || call.callerNumber || call.leadMobile || '',
          direction: call.direction || 'outgoing',
          startedAt: call.startedAt || call.createdAt || '',
          contactPerson: call.contactPerson || '',
          category: call.category || '',
          status: call.outcome || (call.callStatus === 'no_answer' ? 'No Answer' : call.callStatus) || 'Completed',
          time: call.startedAt ? new Date(call.startedAt).toLocaleTimeString('en-IN', { timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit' }) : '',
          duration: call.duration ? fmtTime(call.duration) : '00:00',
          durationSeconds: Number(call.duration) || 0,
          callStatus: call.callStatus || '',
          notes: call.notes || '',
          outcome: call.outcome || (call.callStatus === 'no_answer' ? 'No Answer' : call.callStatus) || 'Completed',
          endTime: call.endedAt ? new Date(call.endedAt).toLocaleTimeString('en-IN', { timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit' }) : '',
          initials: call.leadName?.split(' ').map(w => w[0]).join('') || '??',
        })));
      }
    } catch (error) {
      console.error('Failed to load call history:', error);
    }
  }, []);

  const loadCallStats = useCallback(async () => {
    const key = JSON.stringify(statsFilterRef.current);
    if (statsBusy.current === key) return;
    statsBusy.current = key;
    const seq = ++statsSeqRef.current;
    try {
      if (typeof callService.getStats !== 'function') return;
      const stats = await callService.getStats(statsFilterRef.current);
      if (stats && seq === statsSeqRef.current) {   // ignore an answer for a period that is no longer selected
        setCallStats({
          totalCalls: Number(stats.totalCalls || 0),
          answered: Number(stats.answered || 0),
          notAnswered: Number(stats.notAnswered || 0),
          interested: Number(stats.interested || 0),
          notInterested: Number(stats.notInterested || 0),
          talkSecs: Number(stats.talkSecs ?? 0),
          interrupted: Number(stats.statusCounts?.interrupted || 0) + Number(stats.statusCounts?.interrupted_answered || 0),
        });
        setStatsUpdated(new Date()); setStatsError('');
      }
    } catch (error) {
      if (seq === statsSeqRef.current) setStatsError(error.message || 'Unable to refresh call statistics');
    } finally { if (statsBusy.current === key) statsBusy.current = null; }
  }, []);

  // Period / date changed: clear the old numbers at once and load the new ones.
  useEffect(() => {
    statsFilterRef.current = statsFilter;
    statsSeqRef.current++; statsBusy.current = null;
    setCallStats(null); setStatsUpdated(null); setStatsError('');
    loadCallStats();
  }, [statsFilter, loadCallStats]);

  // Keep the numbers fresh (late talk-time corrections, calls finished by the server after a refresh).
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) { loadCallStats(); loadCallHistory(); } }, 5000);
    const refreshIncoming = () => {
      loadCallStats(); loadCallHistory(); loadLeads(true);
      const id = getBusinessLeadId(activeLeadRef.current);
      if (id) leadService.getLead(id).then(raw => updatePanelLead(id, raw)).catch(() => {});
    };
    window.addEventListener('incoming-disposition-saved', refreshIncoming);
    return () => { clearInterval(timer); window.removeEventListener('incoming-disposition-saved', refreshIncoming); };
  }, [loadCallStats, loadCallHistory]);

  const loadActivityHistory = useCallback(async (lead) => {
    if (!lead) { setActivityHistory([]); return; }
    try {
      const id = getBusinessLeadId(lead);
      if (!id) { setActivityHistory([]); return; }
      const history = await leadService.getLeadHistory(id);
      setActivityHistory(Array.isArray(history) ? history : []);
    } catch (error) {
      console.error('Failed to load lead activity history:', error);
      setActivityHistory([]);
    }
  }, []);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  useEffect(() => {
    loadCallHistory();
    loadCallStats();
  }, [loadCallHistory, loadCallStats]);

  // Districts assigned to this telecaller (set by Super Admin -> District Assignment)
  useEffect(() => {
    let stopped = false;
    leadService.getAssignedDistricts()
      .then(list => {
        if (stopped || !Array.isArray(list)) return;
        const names = list.map(d => d.name || d.district).filter(Boolean);
        setMyDistricts(list.map(d => ({ name: d.name || d.district, leadCount: d.leadCount ?? 0 })));
        // drop a saved selection that is no longer assigned
        setSelectedDistricts(cur => cur.filter(n => names.some(x => x.toLowerCase() === n.toLowerCase())));
      })
      .catch(err => console.warn('Could not load assigned districts:', err));
    return () => { stopped = true; };
  }, []);

  // Single-select: click a district -> ONLY that district's leads. Click "All" -> every assigned district.
  const selectDistrict = (name) => {
    const next = name ? [name] : [];
    setSelectedDistricts(next);
    try { localStorage.setItem('callpanel-districts', JSON.stringify(next)); } catch { /* ignore */ }
    setQueue([]);                      // clear the old district's leads immediately
    queueLenRef.current = 0;
    activeLeadRef.current = null;      // pick the first lead of the new selection
    ++queueRequestRef.current;
    setQueueSegment("All Leads");
    setActiveLead(null);
  };

  // All phone numbers of the active lead (primary + Excel secondary/tertiary columns)
  useEffect(() => {
    if (!activeLead) { setActiveNumbers([]); return undefined; }
    setActiveNumbers(extractLeadNumbers(activeLead));
    const id = getBusinessLeadId(activeLead);
    if (!id) return undefined;
    let stopped = false;
    leadService.getLead(id)
      .then(full => { if (!stopped && full && getBusinessLeadId(activeLeadRef.current) === id) setActiveNumbers(extractLeadNumbers({ ...activeLeadRef.current, ...full })); })
      .catch(() => {});
    return () => { stopped = true; };
  }, [activeLead && getBusinessLeadId(activeLead)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every call made to the active lead (date + time, status, duration, who called)
  useEffect(() => {
    const id = activeLead ? getBusinessLeadId(activeLead) : '';
    if (!id) { setLeadCalls([]); return; }
    let stopped = false;
    callService.getByLead(id)
      .then(list => {
        if (stopped || !Array.isArray(list)) return;
        setLeadCalls([...list].sort((a, b) => new Date(b.startedAt || b.createdAt || 0) - new Date(a.startedAt || a.createdAt || 0)));
      })
      .catch(() => { if (!stopped) setLeadCalls([]); });
    return () => { stopped = true; };
  }, [activeLead, callHistory]);

  useEffect(() => {
    loadActivityHistory(activeLead);
  }, [activeLead, loadActivityHistory]);

  useEffect(() => {
    clearInterval(timerRef.current);
    return () => clearInterval(timerRef.current);
  }, [callState]);

  useEffect(() => {
    if (idleCountdown === null) { clearInterval(idleRef.current); return; }
    if (idleCountdown <= 0) {
      clearInterval(idleRef.current);
      setIdleCountdown(null);
      connectNextLead();
      return;
    }
    idleRef.current = setInterval(() => setIdleCountdown(c => c - 1), 1000);
    return () => clearInterval(idleRef.current);
  }, [idleCountdown]);

  
const makeCall = async (number, { manual = false, lead: forcedLead = null } = {}) => {
  if (dialRequestRef.current || recoveryRequestRef.current || callState !== 'idle' || recoveredCall) {
    showToast('End the existing call before dialing another number.', 'info'); return;
  }
  // forcedLead: used when the call is started from another page (e.g. Demo) before React has
  // finished selecting the lead.
  const leadForCall = forcedLead || activeLead;
  if (!canAgentCall()) {
    showToast(
      'You are not available to make calls. Please change status to Available.',
      'error'
    );
    return;
  }

  if (!number) {
    showToast('No number to call.', 'error');
    return;
  }

  dialRequestRef.current = true;
  try {
    // Do not mark the call as active before the bridge confirms it.
    setCallState('connecting');
    setIsCallActive(false);
    setElapsed(0);
    wasConnectedRef.current = false;
    lastSeenStatusRef.current = '';
    manualCallRef.current = manual ? number : '';
    // show the dialled number when it is not the lead's own primary number (manual dial / Demo contact)
    const sameAsLead = String(number).replace(/\D/g, '').slice(-10) === String(leadForCall?.mobile || '').replace(/\D/g, '').slice(-10);
    lastDialedRef.current = manual ? '' : number;
    setDialedNumber(manual || !sameAsLead ? number : '');

    // The backend takes the telecaller from the login token, so the call always goes to
    // THIS telecaller's own Windows companion.
    const result = await localSimCallService.call({
      leadId: manual ? '' : getBusinessLeadId(leadForCall),
      leadName: manual ? 'Manual dial' : (leadForCall?.name || 'Unknown'),
      leadMobile: number,
    });

    if (!result?.requestId) {
      throw new Error('The CRM server did not accept the call request.');
    }
    setCurrentCallId(result.requestId);

    // Every call (lead list, Leads page, follow-ups, dialpad) is saved to MongoDB as soon as it
    // starts, so it is never lost even if no outcome is saved (page change / logout).
    dialpadCallRef.current = null;
    setDialpadCall(null);
    {
      const leadId = manual ? '' : getBusinessLeadId(leadForCall);
      const base = {
        leadId: leadId || null,
        leadName: leadId ? (leadForCall.name || leadForCall.school || '') : 'Manual dial',
        leadMobile: number,
        contactPerson: leadId ? (leadForCall.contactPerson || '') : '',
        category: leadId ? (leadForCall.category || 'School') : '',
        calledNumber: number,
        callMethod: 'local_sim',
        agentName: user?.fullName || user?.name || user?.username || '',
        startedAt: new Date().toISOString(),
        requestId: result.requestId,          // lets the server store the final duration even after refresh / logout
      };
      const saved = callService.create({ ...base, callStatus: 'initiated', duration: 0 })
        .then(record => {
          loadCallHistory();
          return record?.id || null;
        })
        .catch(error => {
          console.error('Failed to save call record:', error);
          showToast(`Call history not saved: ${error.message}`, 'error');
          return null;
        });
      dialpadCallRef.current = { number, leadId, base, saved, finished: false };
      setDialpadCall({ number, leadId });
    }

    showToast(`Calling ${manual ? number : (leadForCall?.name || number)} from your phone...`, 'info');
  } catch (error) {
    if (error.status === 409 || /call is already pending or active/i.test(error.message || '')) {
      // Recover the owner-scoped call ID instead of discarding the server's state.
      try {
        const existing = await localSimCallService.activeOutgoing();
        if (existing?.requestId) {
          setRecoveredCall(existing);
          setRecoveryError('Finish this existing call to dial a new number.');
          showToast('Previous call recovered. End it, or confirm the phone is idle to clear it.', 'info');
        } else showToast(error.message, 'error');
      } catch (_) { showToast(error.message, 'error'); }
    } else {
      showToast('Call request failed: ' + error.message, 'error');
    }
    setCallState('idle');
    setIsCallActive(false);
    setCurrentCallId(null);
    manualCallRef.current = '';
  } finally {
    dialRequestRef.current = false;
  }
};

// Dial any number typed/pasted on the dialpad (works with or without a selected lead)
const handleDialpadCall = async (rawNumber) => {
  if (!canAgentCall()) {
    showToast('You are not available to make calls. Please change status to Available.', 'error');
    return;
  }
  if (callInFlight || dialRequestRef.current) {
    showToast('A call is already in progress. End it before dialing a new number.', 'error');
    return;
  }
  const number = String(rawNumber || '').replace(/[^0-9+*#]/g, '');
  if (number.replace(/\D/g, '').length < 5) {
    showToast('Enter a valid phone number.', 'error');
    return;
  }
  setShowDialpad(false);

  // If the number belongs to a lead, treat it as a call to that lead.
  const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
  const wanted = last10(number);
  const isOf = (l) => !!l && [l.mobile, l.phoneNumber].some(v => last10(v) === wanted);
  const matched =
    (activeLead && (isOf(activeLead) || activeNumbers.some(n => last10(n.number) === wanted)))
      ? activeLead
      : queue.find(isOf) || null;
  const lead = matched && getBusinessLeadId(matched) ? matched : null;

  if (lead && lead !== activeLead) selectLeadForPanel(lead);
  if (!lead) {
    setFollowUpDate('');
    setFollowUpNote('');
  }
  await makeCall(number, { manual: !lead, lead });
};


  const connectNextLead = useCallback(() => {
    if (!canAgentCall()) {
      showToast('Cannot auto-connect. Agent status is not Available.', 'error');
      setIdleCountdown(null);
      return;
    }
    const idx = queue.findIndex(l => l.id === activeLead?.id);
    const next = queue[idx + 1];
    if (next) {
      startCall(next);
    } else {
      showToast('All leads in queue completed!', 'info');
      setCallState('idle');
    }
  }, [queue, activeLead, canAgentCall]);

  const startCall = (lead) => {
    if (callInFlight || dialRequestRef.current || savingOutcome || savingUpdate || savingContact) {
      showToast('Finish the current call or save before switching leads.', 'info'); return;
    }
    if (!canAgentCall()) {
      showToast('Cannot start call. Agent status is not Available.', 'error');
      return;
    }
    setDialedNumber('');
    clearDialpadCall();
    clearInterval(idleRef.current);
    setIdleCountdown(null);
    setActiveLead(lead);
    setLeadStatus(lead.status || 'New');
    setNotes('');
    setOutcome('Interested');
    setFollowUpDate(lead.tcNextRefollowupDate || '');
    setFollowUpNote(getReadableFollowupNote(lead) === 'Follow-up scheduled' ? '' : getReadableFollowupNote(lead));
    setInterestedIn([]);
    setDetailTab('Customer Details');
    setShowCallInit(true);
  };

  const selectLeadForPanel = (lead) => {
    if ((callState !== 'idle' && activeLead && getBusinessLeadId(lead) !== getBusinessLeadId(activeLead)) || savingContact || savingUpdate || savingOutcome) {
      showToast('Finish the current call or save before switching leads.', 'info'); return;
    }
    if (callState === 'idle') {
      setDialedNumber('');
      clearDialpadCall();
    }
    setActiveLead(lead);
    setLeadStatus(lead.status || 'New');
    setDetailTab('Customer Details');
    setOutcome(lead.status && CALL_OUTCOMES.includes(lead.status) ? lead.status : 'Interested');
    setFollowUpDate(lead.tcNextRefollowupDate || '');
    setFollowUpNote(getReadableFollowupNote(lead) === 'Follow-up scheduled' ? '' : getReadableFollowupNote(lead));
    setNotes(''); // editor is for the next UP entry, not the imported JSON payload
  };


  // Opened from Follow-ups / Leads with { lead, action }: select THAT lead (and start the call).
  const handledNavRef = useRef(null);
  useEffect(() => {
    const target = navigationState?.lead;
    if (!target || handledNavRef.current === navigationState) return;
    if (loading && queue.length === 0) return; // wait for the first lead load
    handledNavRef.current = navigationState;

    const wanted = [navigationState.leadId, target.leadId, target.businessLeadId, target._id, target.id]
      .filter(Boolean).map(String);
    const sameLead = (l) => [getBusinessLeadId(l), l.leadId, l.businessLeadId, l._id, l.id]
      .filter(Boolean).map(String).some(k => wanted.includes(k));

    const openLead = (lead) => {
      setQueueSegment(getQueueGroup(lead));
      selectLeadForPanel(lead);
      if (navigationState.action === 'startCall') startCall(lead);
      // From the Demo page: open this lead and dial THAT number straight away.
      if (navigationState.action === 'callNumber' && navigationState.phone) {
        if (callState !== 'idle') showToast('A call is already in progress. End it before starting a new call.', 'error');
        else makeCall(navigationState.phone, { lead });
      }
    };

    const found = queue.find(sameLead);
    if (found) { openLead(found); return; }

    // Not in the loaded queue (e.g. beyond the first 500) -> fetch it by business leadId.
    (async () => {
      try {
        const businessId = getBusinessLeadId(target) || wanted[0];
        const fresh = await leadService.getLead(businessId);
        const lead = normalizeLead(fresh);
        setQueue(current => current.some(sameLead) ? current : [lead, ...current]);
        openLead(lead);
      } catch (error) {
        // Demo call: the lead could not be fetched -> still dial the demo's number
        if (navigationState.action === 'callNumber' && navigationState.phone) { openLead(normalizeLead(target)); return; }
        showToast(`Could not open that lead: ${error?.message || 'Please try again.'}`, 'error');
      }
    })();
  }, [navigationState, queue, loading]);

  const handleInitiateCall = async (number) => {
    if (!canAgentCall()) {
      showToast('You are not available to make calls. Please change status to Available.', 'error');
      return;
    }
    await makeCall(number);
  };

  const finaliseCall = async () => {
    // A call is in flight: ask the phone (through the companion) to hang up. The panel
    // goes idle when the backend reports the call as finished (see the polling effect).
    if (currentCallId && callState !== 'idle') {
      try {
        const result = await localSimCallService.hangup(currentCallId);
        if (result?.status) applyStatusRef.current(result);
        else showToast('Ending call...', 'info');
      } catch (error) {
        showToast('Could not end the call: ' + error.message, 'error');
      }
      return;
    }

    clearInterval(timerRef.current);
    setLastCallDuration(elapsed);
    setCallState('idle');
    setIsCallActive(false);
    setCurrentCallId(null);
    setShowOutcome(false);
  };

  // Sends HOLD / RESUME / MUTE / UNMUTE to the phone (CRM -> backend -> Windows companion -> Bluetooth -> phone)
  // and waits for the phone to confirm. Returns true only when the phone confirmed it.
  const runCallControl = async (action) => {
    if (!currentCallId) { showToast('No active call to control.', 'error'); return false; }
    if (controlBusy) return false;
    setControlBusy(true);
    try {
      const res = await localSimCallService[action.toLowerCase()](currentCallId);
      // Already in the requested state: the backend sends nothing to the phone.
      if (!res?.followUpRequestId) return true;
      const result = await localSimCallService.waitForAction(res.followUpRequestId);
      if (!result.ok) {
        showToast(`${action} failed: ${result.message}`, 'error');
        return false;
      }
      return true;
    } catch (error) {
      showToast(error?.message || `${action} failed.`, 'error');
      return false;
    } finally {
      setControlBusy(false);
    }
  };

  const handleMute = async () => {
    const action = isMuted ? 'UNMUTE' : 'MUTE';
    if (await runCallControl(action)) {
      setIsMuted(action === 'MUTE');
      showToast(action === 'MUTE' ? 'Microphone muted.' : 'Microphone unmuted.', 'info');
    }
  };

  const handleHold = async () => {
    const action = callState === 'onhold' ? 'RESUME' : 'HOLD';
    if (await runCallControl(action)) {
      setCallState(action === 'HOLD' ? 'onhold' : 'connected');
      showToast(action === 'HOLD' ? 'Call put on hold.' : 'Call resumed.', 'info');
    }
  };

  const handleSaveDisposition = async () => {
    if (savingOutcome || savingUpdate || savingContact || isListening || callState !== 'idle') {
      showToast('Finish the call or current update before saving the disposition.', 'info'); return;
    }
    const dp = dialpadCallRef.current;
    if (dp && !dp.leadId) { await saveDialpadOutcome(dp); return; }
    if (!activeLead) { showToast('Select a lead first.', 'error'); return; }
    // Follow-up date / note are OPTIONAL. Only a NEW date the telecaller picked must be valid and in the future.
    const followUpChanged = !!followUpDate && followUpDate !== (activeLead.tcNextRefollowupDate || '');
    if (followUpChanged) {
      const selectedDate = new Date(followUpDate);
      if (Number.isNaN(selectedDate.getTime())) { showToast('Please enter a valid follow-up date and time.', 'error'); return; }
      if (selectedDate.getTime() <= Date.now()) { showToast('Follow-up date and time must be in the future.', 'error'); return; }
    }

    const businessLeadId = getBusinessLeadId(activeLead);
    if (!businessLeadId) {
      showToast('Business Lead ID is missing. Refresh the lead list and try again.', 'error');
      return;
    }

    setSavingOutcome(true);
    try {
      const durationSeconds = Math.max(0, Number(lastCallDuration || elapsed || 0));
      const endedAt = new Date();
      const callData = {
        leadId: businessLeadId,
        leadName: activeLead.name || activeLead.school || '',
        leadMobile: activeLead.mobile || activeLead.phoneNumber || '',
        contactPerson: activeLead.contactPerson || '',
        category: activeLead.category || 'School',
        calledNumber: lastDialedRef.current || activeLead.mobile || activeLead.phoneNumber || '',
        callMethod: 'local_sim',
        callStatus: 'ended',
        outcome,
        notes: notes.trim(),
        followUpDate: followUpChanged ? followUpDate : '',
        followUpNote: followUpChanged || followUpNote.trim() !== getReadableFollowupNote(activeLead) ? followUpNote.trim() : '',
        duration: durationSeconds,
        sentiment,
        interestedIn,
        agentUsername: user?.username || 'admin',
        agentName: user?.fullName || user?.name || 'Admin',
        startedAt: new Date(endedAt.getTime() - durationSeconds * 1000).toISOString(),
        endedAt: endedAt.toISOString(),
      };

      await saveCallRecord(businessLeadId, callData);
      const updatedLead = updatePanelLead(businessLeadId, await leadService.getLead(businessLeadId));
      dispositionRef.current = null;
      clearDialpadCall();
      setNotes('');
      if (followUpDate) setFollowUps(current => {
        const withoutCurrent = current.filter(item => String(item.id) !== String(businessLeadId));
        return [{
          id: businessLeadId,
          lead: updatedLead.name || updatedLead.school || 'Lead',
          date: formatFollowupDate(followUpDate),
          time: '',
          type: outcome,
          note: followUpNote.trim(),
          status: 'Pending',
        }, ...withoutCurrent];
      });

      await Promise.all([loadCallHistory(), loadCallStats()]);
      loadLeads(true); // refresh in the background, do not block the UI
      setFollowUpDate('');
      setFollowUpNote('');
      showToast('Call outcome saved successfully.', 'success');

      // ---- move to the next lead automatically ----
      // segmentLeads = the leads of the tab / district / search the telecaller is working in,
      // exactly as it was when they clicked Save (so the saved lead is still in it).
      const list = segmentLeads;
      const at = list.findIndex(l => getBusinessLeadId(l) === businessLeadId);
      const next = list.slice(at + 1).find(l => getBusinessLeadId(l) !== businessLeadId &&
        (!autoNext || (getQueueGroup(l) !== 'Done' && extractLeadNumbers(l).length > 0)));

      if (!next) {
        showToast('Queue completed. No more leads in this list.', 'info');
      } else if (autoNext && canAgentCall()) {
        startCall(next);            // shows the next lead and opens its call window
      } else {
        selectLeadForPanel(next);   // only shows the next lead
      }
    } catch (error) {
      console.error('Failed to save call disposition:', error);
      showToast(`Save failed: ${error?.message || 'Please try again.'}`, 'error');
    } finally {
      setSavingOutcome(false);
    }
  };

  const handleSaveNotes = async () => {
    const updateText = notes.trim();
    if (!updateText) { showToast('Please enter an update.', 'error'); return; }
    if (savingUpdate || savingOutcome || savingContact || isListening) return;
    if (dialpadCallRef.current && !dialpadCallRef.current.leadId) { showToast('Link this call to a school first.', 'error'); return; }

    // use the selected lead, else the last lead the telecaller worked on
    const targetLead = activeLead || lastLeadRef.current;
    const businessLeadId = getBusinessLeadId(targetLead);
    if (!businessLeadId) {
      showToast('Select a lead first, then save the update.', 'error');
      return;
    }

    setSavingUpdate(true);
    try {
      // The server appends the next UPn to the lead in MongoDB (no stale-notes overwrite).
      const res = await leadService.addLeadUpdate(businessLeadId, updateText);
      const saved = res?.data || res || {};
      if (!saved.notes) throw new Error('Server did not return the saved update.');

      const updatedLead = updatePanelLead(businessLeadId, saved);
      const savedLabel = getLeadUpdates(updatedLead)[0]?.label || 'update';
      if (getBusinessLeadId(activeLeadRef.current) === businessLeadId) setNotes('');
      stopVoiceRecognition();
      showToast(`Saved successfully as ${savedLabel}.`, 'success');
      setFollowUps(current => current.map(item => item.id === businessLeadId ? { ...item, note: updateText } : item));
    } catch (error) {
      console.error('Failed to save UP update:', error);
      showToast(`Update could not be saved: ${error?.message || 'Server error'}`, 'error');
    } finally {
      setSavingUpdate(false);
    }
  };

  const stopVoiceRecognition = useCallback(() => {
    const recognition = recognitionRef.current;
    if (recognition) {
      try { recognition.stop(); } catch (error) { /* already stopped */ }
    }
    if (!recognition) { setIsListening(false); setInterimTranscript(''); }
  }, []);

  const startVoiceRecognition = () => {
    const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionApi) {
      showToast('Voice typing is not supported in this browser. Please use the latest Google Chrome.', 'error');
      return;
    }
    if (!activeLead || (dialpadCallRef.current && !dialpadCallRef.current.leadId)) {
      showToast('Select or link a school before recording a voice update.', 'error');
      return;
    }
    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch (error) { /* ignore */ }
      recognitionRef.current = null;
    }

    const recognition = new SpeechRecognitionApi();
    recognition.lang = voiceLanguage === 'tanglish' ? 'ta-IN' : voiceLanguage;
    const mode = voiceLanguage;
    const recordingLead = getBusinessLeadId(activeLead);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;

    recognition.onstart = () => {
      setIsListening(true);
      setInterimTranscript('');
      showToast(`Listening (${voiceLanguage})… speak clearly.`, 'info');
    };
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition || getBusinessLeadId(activeLeadRef.current) !== recordingLead) return;
      let finalText = '';
      let interimText = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const transcript = event.results[index][0]?.transcript || '';
        if (event.results[index].isFinal) finalText += ' ' + speechText(mode, transcript);
        else interimText += ' ' + speechText(mode, transcript);
      }
      if (finalText.trim()) {
        setNotes((previous) => {
          const prefix = previous.trim();
          return `${prefix ? `${prefix} ` : ''}${finalText.trim()}`.slice(0, 2000);
        });
      }
      setInterimTranscript(interimText);
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      setIsListening(false);
      setInterimTranscript('');
      const messages = {
        'not-allowed': 'Microphone permission is blocked. Allow microphone access for this site and try again.',
        'audio-capture': 'No microphone was detected. Connect or select a microphone and try again.',
        'network': 'Speech recognition network error. Check your internet connection and try again.',
        'no-speech': 'No speech was detected. Press Start Speaking and try again.',
      };
      showToast(messages[event.error] || `Voice recognition error: ${event.error}`, 'error');
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      setIsListening(false);
      setInterimTranscript('');
      if (recognitionRef.current === recognition) recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch (error) {
      recognitionRef.current = null;
      setIsListening(false);
      showToast(`Could not start microphone: ${error.message}`, 'error');
    }
  };

  useEffect(() => () => {
    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch (error) { /* ignore during unmount */ }
      recognitionRef.current = null;
    }
  }, []);

  const handleCopyMobile = () => {
    navigator.clipboard?.writeText(dialedNumber || activeLead?.mobile || '').catch(()=>{});
    showToast('📋 Mobile number copied!');
  };

  const refreshQueue = async () => {
    await loadLeads(true);
    showToast('Queue refreshed!', 'info');
  };

  const filteredQueue = queue.filter(l =>
    l.name?.toLowerCase().includes(queueSearch.toLowerCase()) ||
    l.mobile?.includes(queueSearch) ||
    (l.contactPerson && l.contactPerson.toLowerCase().includes(queueSearch.toLowerCase())) ||
    (l.namedContacts || []).some(c => String(c.number).includes(queueSearch) || String(c.contactPerson).toLowerCase().includes(queueSearch.toLowerCase()))
  );

  const callStateLabel = { connecting:'Sending call request…', connected:'Call Connected', ringing:'Ringing…', onhold:'On Hold (phone)', muted:'Muted (UI only)', ended:'Call Ended', idle:'Idle' };
  const canControl = (callState === 'connected' || callState === 'muted' || callState === 'onhold') && canAgentCall();

  // The numbers of the selected period / date come only from the server. A zero stays zero (no fallback to older history).
  const totalCalls = callStats?.totalCalls;
  const answeredCalls = callStats?.answered;
  const interestedCalls = callStats?.interested;
  const notAnsweringCalls = callStats?.notAnswered;
  const talkSeconds = callStats?.talkSecs;
  const answerRate = totalCalls ? Math.round((answeredCalls / totalCalls) * 100) : 0;
  const interestedRate = totalCalls ? Math.round((interestedCalls / totalCalls) * 100) : 0;
  const notAnsweringRate = totalCalls ? Math.round((notAnsweringCalls / totalCalls) * 100) : 0;

  const queueCounts = { 'All Leads': queue.length, 'Follow-ups': 0, 'New Leads': 0, 'No Response': 0, 'Done': 0 };
  queue.forEach(l => { const g = getQueueGroup(l); if (queueCounts[g] !== undefined) queueCounts[g] += 1; });

  const segmentLeads = queueSegment === "All Leads" ? filteredQueue : filteredQueue.filter(lead => getQueueGroup(lead) === queueSegment);

  const renderStatus = (status) => {
    const key = status || 'New';
    if (['interrupted','interrupted_answered'].includes(key)) return <span className="ref-status" style={{background:'#fff3d6',color:'#92400e'}}>{key === 'interrupted_answered' ? 'Answered · Interrupted' : 'Interrupted'}</span>;
    return <span className="ref-status" style={STATUS_COLORS[key] || STATUS_COLORS.New}>{key}</span>;
  };

  return (
    <div className="cp-page ref-call-panel">
      {toast && <Toast msg={toast.msg} type={toast.type} onClose={() => setToast(null)} />}

      <header className="ref-header">
        <div className="ref-brand">
          <div className="ref-brand-icon"><PhoneCall size={24} /></div>
          <div>
            <h1>CALL PANEL</h1>
            <p>Telecaller Workspace</p>
          </div>
        </div>
        <div className="ref-header-actions">
          <AgentStatusSelector status={agentStatus} onChange={setAgentStatus} isCallActive={isCallActive} />
          <div className="ref-user-chip">
            <Avatar initials={user?.fullName?.split(' ').map(w => w[0]).join('') || user?.username?.slice(0,2) || 'TC'} name={user?.fullName || user?.username || 'Telecaller'} size={38} />
            <div><strong>{user?.fullName || user?.username || 'Telecaller'}</strong><span>Telecaller</span></div>
          </div>
        </div>
      </header>

      <section className="ref-performance">
        <div className="ref-section-title">{filterLabel(statsFilter).toUpperCase()} PERFORMANCE</div>
        <div style={{ margin: '6px 0 10px' }}><PeriodFilter value={statsFilter} onChange={setStatsFilter} /></div>
        <div role="status" style={{fontSize:12,color:statsError ? "#b91c1c" : "#64748b",marginBottom:8}}>{statsError ? "Refresh failed — showing last available values. " + statsError : statsUpdated ? "Updated " + statsUpdated.toLocaleTimeString("en-IN", {timeZone:"Asia/Kolkata"}) + " IST · refreshes every 5s" : "Loading live performance…"}</div>
        {callStats?.interrupted > 0 && <p role="status" style={{fontSize:12,color:"#9a3412"}}>{callStats.interrupted} interrupted call(s): talk time may be incomplete until the phone log is received.</p>}
        <div className="ref-performance-row">
          <div className="ref-metric"><span className="metric-icon blue">⌕</span><div><small>TOTAL CALLS</small><b>{totalCalls ?? "—"}</b><em>{filterLabel(statsFilter)}</em></div></div>
          <div className="ref-metric"><span className="metric-icon green">✓</span><div><small>ANSWERED</small><b>{answeredCalls ?? "—"}</b><em>{callStats ? answerRate + "%" : "—"}</em></div></div>
          <div className="ref-metric"><span className="metric-icon yellow">★</span><div><small>INTERESTED</small><b>{interestedCalls ?? "—"}</b><em>{callStats ? interestedRate + "%" : "—"}</em></div></div>
          <div className="ref-metric"><span className="metric-icon purple">♟</span><div><small>NOT ANSWERING</small><b>{notAnsweringCalls ?? "—"}</b><em>{callStats ? notAnsweringRate + "%" : "—"}</em></div></div>
          <div className="ref-metric"><span className="metric-icon orange">◷</span><div><small>TALK TIME</small><b>{talkSeconds == null ? "—" : fmtTime(talkSeconds)}</b><span className="metric-sub">Total</span></div></div>
          <div className="ref-agent-status-card"><small>AGENT STATUS</small><div><span className="status-dot-sm dot-green"></span><strong>{agentStatus}</strong></div><span>Since {new Date().toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span><button onClick={() => setAgentStatus(agentStatus === 'Available' ? 'Away' : 'Available')}>Change Status</button></div>
        </div>
      </section>

      <PastCallDuration calls={callHistory} fmtTime={fmtTime} />

      <StatusWarningBanner status={agentStatus} />

      <div className="ref-main-grid">
        <section className="ref-card ref-queue-card">
          <div className="ref-card-title-row"><h2>CALL QUEUE <span>({queue.length})</span></h2><button className="ref-filter-btn" onClick={refreshQueue}><RefreshCw size={16} /></button></div>
          {myDistricts.length > 0 && (
            <div className="cp-district-bar" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
              <button
                onClick={() => selectDistrict(null)} disabled={callInFlight || savingContact || savingOutcome || savingUpdate}
                style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #7b1113', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                  background: selectedDistricts.length === 0 ? '#7b1113' : '#fff', color: selectedDistricts.length === 0 ? '#fff' : '#7b1113' }}
              >All ({myDistricts.reduce((n, d) => n + (d.leadCount || 0), 0)})</button>
              {myDistricts.map(d => {
                const on = selectedDistricts.length === 1 && selectedDistricts[0].toLowerCase() === d.name.toLowerCase();
                return (
                  <button
                    key={d.name}
                    onClick={() => selectDistrict(d.name)} disabled={callInFlight || savingContact || savingOutcome || savingUpdate}
                    style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #7b1113', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                      background: on ? '#7b1113' : '#fff', color: on ? '#fff' : '#7b1113' }}
                  >{d.name} ({d.leadCount})</button>
                );
              })}
            </div>
          )}
          <div className="ref-search"><span>⌕</span><input placeholder="Search leads..." value={queueSearch} onChange={e => setQueueSearch(e.target.value)} /></div>
          <div className="ref-queue-tabs">
            {[
              ['All Leads', queueCounts['All Leads'], 'green'],
              ['Follow-ups', queueCounts['Follow-ups'], 'red'],
              ['New Leads', queueCounts['New Leads'], 'green'],
              ['No Response', queueCounts['No Response'], 'orange'],
              ['Done', queueCounts['Done'], 'green']
            ].map(([label,count,tone]) => <button key={label} className={queueSegment === label ? 'active' : ''} onClick={() => setQueueSegment(label)}>{label} <span className={`count ${tone}`}>{count}</span></button>)}
          </div>
          <div className="ref-queue-list">
            {loading ? <div className="cp-empty">Loading leads...</div> : segmentLeads.length === 0 ? <div className="cp-empty">No leads found.</div> : segmentLeads.map(lead => (
              <div key={lead.id} className={`ref-lead-row ${activeLead?.id === lead.id ? 'selected' : ''}`} onClick={() => { if (!callInFlight) selectLeadForPanel(lead); }}>
                <Avatar initials={lead.initials} name={lead.name} size={40} />
                <div className="ref-lead-main"><strong>{lead.slNo != null ? lead.slNo + '. ' : ''}{lead.name}</strong><span>{lead.contactPerson || '--'}</span><small>☎ {lead.mobile || 'N/A'}{lead.district ? ` · ${lead.district}` : ''}</small>
                  <small style={{ display: 'block', marginTop: 2, fontWeight: 600, color: lead.callCount > 0 ? '#b45309' : '#6b7280' }}>
                    {lead.callCount > 0
                      ? `📞 Called ${lead.callCount} time${lead.callCount > 1 ? 's' : ''} · last ${fmtCallStamp(lead.lastCalledAt)}`
                      : '📞 Not called yet'}
                  </small></div>
                <div className="ref-lead-side"><span className={`ref-queue-state ${getQueueGroup(lead) === 'Follow-ups' ? 'follow' : getQueueGroup(lead) === 'No Response' ? 'no-response' : 'new'}`}>{getQueueGroup(lead) === 'Follow-ups' ? 'Follow-up' : getQueueGroup(lead) === 'No Response' ? 'No Response' : getQueueGroup(lead) === 'Done' ? 'Done' : 'New'}</span><button onClick={e => {e.stopPropagation(); startCall(lead)}} disabled={!canAgentCall() || callInFlight || savingOutcome || savingContact || savingUpdate}><PhoneCall size={18} /></button></div>
              </div>
            ))}
          </div>
          <button className="ref-load-more" onClick={refreshQueue}>Refresh Leads <span>⟳</span></button>
        </section>

        <section className="ref-card ref-active-card">
          {currentCallId && callState !== 'idle' && callConnectionLost && <div className="ref-recovered-call" role="status">
            <strong>Phone connection interrupted</strong>
            <p>Check the phone after the power or connection returns. If the call is already ended, clear the old call.</p>
            <button type="button" disabled={endingRecovered} onClick={() => confirmPhoneEnded(currentCallId, true)}>Phone idle — clear old call</button>
            {recoveryError && <p>{recoveryError}</p>}
          </div>}
          {recoveredCall && <div className="ref-recovered-call" role="status">
            <strong>{recoveredCall.recoveryRequired ? "Previous call interrupted" : "Previous outgoing call still active"}</strong>
            <div>{recoveredCall.leadName || 'Outgoing call'} · {recoveredCall.leadMobile || 'Unknown number'}</div>
            <small>{recoveredCall.status} · {fmtTime(Number(recoveredCall.duration) || 0)}</small>
            <p>{recoveryError || recoveredCall.message || 'End this call before dialing again.'}</p>
            <button type="button" disabled={endingRecovered}
              onClick={endRecoveredCall}><PhoneOff size={16}/> {endingRecovered ? 'Requesting…' : 'End Previous Call'}</button>
            <button type="button" disabled={endingRecovered}
              onClick={() => confirmPhoneEnded(recoveredCall.requestId)}>Phone idle — clear old call</button>
            <small>After a power cut, use this only if the phone is no longer in a call. Talk time may be incomplete.</small>
          </div>}

          {incomingLive && <div className="crm-incoming-live" role="status">
            <span>Incoming · {incomingLive.leadMobile || 'Unknown caller'}</span>
            <strong>{incomingLive.status === 'CONNECTED' ? 'Call Connected' : incomingLive.status === 'ON_HOLD' ? 'On Hold' : 'Ringing'}</strong>
            <span className="crm-incoming-time">{fmtTime(Number(incomingLive.duration) || 0)}</span>
          </div>}
          <div className="ref-card-title-row"><h2>ACTIVE CALL</h2><span className={`ref-live ${callState === 'connected' || incomingLive?.status === 'CONNECTED' ? 'on' : ''}`}><i></i>{incomingLive ? (incomingLive.status === 'CONNECTED' ? 'Call Connected' : incomingLive.status === 'ON_HOLD' ? 'On Hold' : 'Incoming — Ringing') : recoveredCall ? 'Previous call active' : callState === 'idle' ? 'Ready' : `${callStateLabel[callState]}${isMuted ? ' • Muted' : ''}`}</span></div>
          <div
            title={bridgeHealth.message || ''}
            style={{
              margin: '0 0 10px', padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600,
              background: bridgeHealth.state === 'READY' ? '#dcfce7' : bridgeHealth.state === 'UNKNOWN' ? '#f3f4f6' : '#fee2e2',
              color: bridgeHealth.state === 'READY' ? '#15803d' : bridgeHealth.state === 'UNKNOWN' ? '#6b7280' : '#b91c1c',
            }}
          >
            {bridgeHealth.state === 'READY' && 'Phone bridge ready - calls will dial from your phone'}
            {bridgeHealth.state === 'PHONE_NOT_CONNECTED' && 'Companion online, but your phone is not connected over Bluetooth'}
            {bridgeHealth.state === 'OFFLINE' && 'Windows companion is offline - open IndoCRM Companion on your PC'}
            {bridgeHealth.state === 'UNKNOWN' && (bridgeHealth.message || 'Checking phone bridge...')}
          </div>
          <div className="ref-active-body">
            <div className="ref-active-identity">
              <Avatar initials={activeLead?.initials} name={activeLead?.name || 'Lead'} size={52} />
              <h3>{activeLead?.name || 'No lead selected'}</h3>
              <span>{activeLead?.contactPerson || '--'}</span>
              <span>☎ {dialedNumber ? `${dialedNumber}${manualCallRef.current ? ' (manual dial)' : ' (alternate number)'}` : (activeLead?.mobile || 'No number')}</span>
              <strong className={callState === 'connected' ? 'connected' : ''}><i></i>{callState === 'connected' ? 'CONNECTED' : callState === 'ringing' ? 'RINGING' : callState === 'connecting' ? 'REQUEST PENDING' : 'READY'}</strong>
              <div className="ref-active-timer">{fmtTime(elapsed)}</div>
            </div>
            <div className="ref-call-controls">
              <button onClick={handleMute} disabled={!canControl || controlBusy}>{isMuted ? <MicOff size={18}/> : <Mic size={18}/>}<span>{isMuted ? 'Unmute' : 'Mute'}</span></button>
              <button onClick={handleHold} disabled={!canControl || controlBusy}>{callState === 'onhold' ? <Play size={18}/> : <Pause size={18}/>}<span>{callState === 'onhold' ? 'Resume' : 'Phone Hold'}</span></button>
              <button onClick={() => setShowDialpad(true)} disabled={!canAgentCall() || callInFlight} title="Dial any number"><Phone size={18}/><span>Dialpad</span></button>
              <button className="end" onClick={finaliseCall} disabled={callState === 'idle' || endingRecovered}><PhoneOff size={18}/><span>End Call</span></button>
            </div>
          </div>
          {currentCallId && callState !== 'idle' && !callConnectionLost && <button type="button" className="ref-outage-link" disabled={endingRecovered} onClick={() => confirmPhoneEnded(currentCallId, true)}>Call already ended on phone? Clear old call</button>}
          <div className="ref-recording"><span>REC</span><span>Use the Call audio recording panel after the call connects and the caller agrees.</span></div>
          <div className="ref-current-number"><span>☎</span><div><small>Current Number</small><strong>{dialedNumber || activeLead?.mobile || '--'}</strong></div><button onClick={handleCopyMobile}>⧉</button></div>
          {activeLead && !(dialpadCall && !dialpadCall.leadId) && <div className="ref-contact-card">
            <div className="ref-contact-head"><strong>School contacts</strong><button type="button" onClick={()=>setContactOpen(v=>!v)} disabled={savingContact}><Plus size={15}/> {contactOpen ? 'Close' : 'Add contact'}</button></div>
            {contactOpen && <form onSubmit={saveNamedContact} className="ref-contact-form">
              <small>Adding to {activeLead.name}</small>
              <label>Contact name<input value={contactName} onChange={e=>setContactName(e.target.value)} maxLength={150} required placeholder="Principal / office contact"/></label>
              <label>Phone number<input type="tel" value={contactNumber} onChange={e=>setContactNumber(e.target.value)} maxLength={24} required placeholder="10-digit phone number"/></label>
              <button type="submit" disabled={savingContact || savingOutcome || savingUpdate}>{savingContact?'Saving…':'Save contact'}</button>
            </form>}
          </div>}
          {activeNumbers.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0' }}>
              {activeNumbers.map(n => (
                <button
                  key={n.number}
                  disabled={!canAgentCall() || callInFlight}
                  onClick={() => makeCall(n.number)}
                  title={`Call ${n.label}`}
                  style={{ padding: '4px 10px', borderRadius: 999, border: '1px solid #7b1113', background: '#fff', color: '#7b1113', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                >📞 {n.person || n.label}: {n.number}</button>
              ))}
            </div>
          )}
        </section>

        <section className="ref-card ref-disposition-card">
          <h2>CALL DISPOSITION</h2>
          {dialpadCall && !dialpadCall.leadId && (
            <div style={{ margin: '0 0 10px', padding: '8px 10px', borderRadius: 8, background: '#fef3c7', color: '#92400e', fontSize: 13 }}>
              New number <b>{dialpadCall.number}</b>. Add the client details to save it as a lead.
              {!callInFlight && <button type="button" onClick={clearDialpadCall} style={{ marginLeft: 8, border: 'none', background: 'transparent', textDecoration: 'underline', cursor: 'pointer', color: 'inherit' }}>Skip</button>}
              <NewContactForm
                key={dialpadCall.number}
                number={dialpadCall.number}
                districts={myDistricts}
                defaultDistrict={selectedDistricts[0]}
                onSave={handleSaveNewContact}
              />
            </div>
          )}
          <div className="ref-form-group"><label>Outcome <b>*</b></label><select value={outcome} onChange={e => setOutcome(e.target.value)}>{CALL_OUTCOMES.map(o => <option key={o}>{o}</option>)}</select></div>
          <div className="ref-form-group"><label>Interested In</label><div className="ref-check-row">{['School','College','Both'].map(item => <label key={item}><input type="checkbox" checked={interestedIn.includes(item)} onChange={() => setInterestedIn(p => p.includes(item) ? p.filter(x => x !== item) : [...p, item])}/>{item}</label>)}</div></div>
          <div className="ref-form-group"><label>Customer Sentiment</label><div className="ref-sentiments">{[['😊','Positive'],['😐','Neutral'],['😡','Negative']].map(([icon,label]) => <button key={label} className={sentiment === label ? 'active' : ''} onClick={() => setSentiment(label)}><span>{icon}</span>{label}</button>)}</div></div>
          <div className="ref-form-group"><label>Next Follow-up Date & Time (optional)</label><input type="datetime-local" value={followUpDate} onChange={e => setFollowUpDate(e.target.value)} /></div>
          <div className="ref-form-group"><label>Follow-up Note (optional)</label><textarea rows={2} maxLength={1000} value={followUpNote} onChange={e => setFollowUpNote(e.target.value)} placeholder="What should be discussed in the next follow-up?" /></div>
          {notes.trim() && <div className="ref-disposition-draft"><strong>Unsaved update — will be included in this outcome</strong><p>{notes}</p><button type="button" onClick={()=>setDetailTab('Updates')}>Review update</button></div>}
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 10px', fontSize: 13, color: '#374151' }}>
            <input type="checkbox" checked={autoNext} onChange={e => toggleAutoNext(e.target.checked)} />
            After saving, open the call window for the next lead automatically
          </label>
          <button className="ref-save-outcome" onClick={handleSaveDisposition} disabled={savingOutcome || savingUpdate || savingContact || isListening || callInFlight || (!activeLead && !(dialpadCall && !dialpadCall.leadId))}>{savingOutcome ? 'Saving...' : 'SAVE OUTCOME & CONTINUE'}</button>
        </section>
      </div>

      <section className="ref-bottom-card">
        <div className="ref-detail-tabs">
          {['Customer Details','Updates','Call History','Follow-ups'].map(tab => <button key={tab} className={detailTab === tab ? 'active' : ''} onClick={() => setDetailTab(tab)}>{tab}{tab === 'Follow-ups' && followUps.length ? ` (${followUps.length})` : ''}</button>)}
        </div>
        <div className="ref-bottom-grid">
          <div className="ref-customer-panel">
            {activeLead ? <>
              <div className="ref-info-col">
                {[['Lead ID', activeLead.leadId || activeLead.id],['Organization', activeLead.organization || activeLead.name],['Contact Person', activeLead.contactPerson || '--'],['Mobile', activeLead.mobile || '--'],['Email', activeLead.email || '--']].map(([k,v]) => <div className="ref-info-row" key={k}><span>{k}</span><strong>{v}</strong></div>)}
              </div>
              <div className="ref-info-col">
                {[['Phone Numbers', activeNumbers.length ? activeNumbers.map(n => n.number).join(' · ') : (activeLead.mobile || '--')],['District', activeLead.district || '--'],['Area', activeLead.area || '--'],['Category', activeLead.category || 'School'],['Source', activeLead.source || '--'],['Campaign', activeLead.campaign || '--']].map(([k,v]) => <div className="ref-info-row" key={k}><span>{k}</span><strong>{v}</strong></div>)}
              </div>
            </> : <div className="cp-empty">Select a lead to view customer details.</div>}
          </div>

          <div className="ref-update-panel">
            {detailTab === 'Customer Details' && <>
              <div className="ref-panel-title">Voice Update</div>
              <div className="ref-voice-controls" style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',margin:'8px 0'}}>
                <select aria-label="Voice recognition language" value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} disabled={isListening} style={{padding:'8px',border:'1px solid #d1d5db',borderRadius:6}}>
                  <option value="tanglish">Tanglish (Roman Tamil)</option><option value="ta-IN">Tamil</option>
                  <option value="en-IN">English (India)</option>
                 
                </select>
                {!isListening
                  ? <button className="ref-outline-btn" onClick={startVoiceRecognition}><Mic size={15}/> Start Speaking</button>
                  : <button className="ref-outline-btn" onClick={stopVoiceRecognition} style={{borderColor:'#dc2626',color:'#dc2626'}}><MicOff size={15}/> Stop Listening</button>}
              </div>
              {isListening && <p role="status" style={{color:'#b91c1c',fontSize:12,margin:'4px 0'}}>● Listening… speak now</p>}
              {interimTranscript && <p style={{fontSize:12,color:'#64748b',margin:'4px 0'}}>Recognising: {interimTranscript}</p>}
              <p className="ref-update-hint">Tanglish uses Tamil speech recognition with approximate Roman Tamil. Review the text and correct names or English words before saving.</p>
              <button className="ref-view-all" onClick={() => setDetailTab('Updates')}>Open Updates to review and save</button>
            </>}
            {detailTab === 'Updates' && <div className="ref-updates-view">
              <div className="ref-panel-title">Voice Update</div>
              <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',margin:'6px 0 10px'}}>
                <select aria-label="Voice recognition language" value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} disabled={isListening} style={{padding:'8px',border:'1px solid #d1d5db',borderRadius:6}}>
                  <option value="tanglish">Tanglish (Roman Tamil)</option><option value="ta-IN">Tamil</option><option value="en-IN">English (India)</option><option value="hi-IN">Hindi</option>
                </select>
                {!isListening
                  ? <button className="ref-outline-btn" onClick={startVoiceRecognition}><Mic size={15}/> Start Speaking</button>
                  : <button className="ref-outline-btn" onClick={stopVoiceRecognition} style={{borderColor:'#dc2626',color:'#dc2626'}}><MicOff size={15}/> Stop Listening</button>}
              </div>
              {isListening && <p role="status" style={{color:'#b91c1c',fontSize:12,margin:'4px 0'}}>● Listening… speak now</p>}
              {interimTranscript && <p style={{fontSize:12,color:'#64748b',margin:'4px 0'}}>Recognising: {interimTranscript}</p>}
              <div className="ref-panel-title">Updates <span>{getLeadUpdates(updateLead).length} saved</span></div>
              <div className="ref-updates-list">
                {getLeadUpdates(updateLead).length ? getLeadUpdates(updateLead).map((item) => (
                  <article className="ref-up-item" key={item.number}>
                    <strong>{item.label}</strong><p>{item.value}</p>
                  </article>
                )) : <p className="ref-updates-empty">No UP updates have been uploaded for this lead yet.</p>}
              </div>
              <div className="ref-up-editor">
                <label htmlFor="telecaller-new-update">Add next update</label>
                <textarea id="telecaller-new-update" value={notes} onChange={e => setNotes(e.target.value)} maxLength={2000} placeholder="Enter the latest customer update..." rows={3}/>
                <div className="ref-note-footer"><span>{notes.length}/2000 · Next: UP{getLeadUpdates(updateLead).reduce((max, item) => Math.max(max, item.number), 0) + 1}</span><button onClick={handleSaveNotes} disabled={!updateLead || !notes.trim() || savingUpdate || savingOutcome || savingContact || isListening}>{savingUpdate ? 'Saving...' : 'Save Update'}</button></div>
              </div>
            </div>}
            {detailTab === 'Call History' && <div className="ref-scroll-panel">
              <strong>Call History{activeLead ? ` — ${activeLead.name}` : ''}</strong>
              <p style={{ margin: '4px 0 8px', fontSize: 13 }}>
                {leadCalls.length > 0 ? `Called ${leadCalls.length} time${leadCalls.length > 1 ? 's' : ''}` : 'Not called yet'}
              </p>
              {leadCalls.map((c, i) => (
                <div className="ref-call-history-row" key={c.id || i}>
                  <span>#{leadCalls.length - i} · {fmtCallStamp(c.startedAt || c.createdAt)}</span>
                  <b>{String(c.callStatus || '').startsWith('interrupted') ? '≈ ' : ''}{c.duration ? fmtTime(c.duration) : '00:00'}</b>
                  {renderStatus(c.outcome || c.callStatus)}
                  {c.agentName && <small style={{ color: '#6b7280' }}>{c.agentName}</small>}
                </div>
              ))}
              {leadCalls.length === 0 && <p>No calls to this lead yet.</p>}
              <strong style={{ display: 'block', marginTop: 14 }}>My recent calls (including dialpad)</strong>
              {callHistory.slice(0, 20).map((c) => (
                <div className="ref-call-history-row" key={`mine-${c.id}`}>
                  <span>{c.name} · {c.number} · {fmtCallStamp(c.startedAt)}</span>
                  <b>{c.duration}</b>
                  {renderStatus(c.status)}
                </div>
              ))}
              {callHistory.length === 0 && <p>No calls yet.</p>}
            </div>}
            {detailTab === 'Follow-ups' && <div className="ref-scroll-panel"><strong>Upcoming Follow-ups</strong>{followUps.length ? followUps.slice(0,6).map((f,i)=><div className="ref-followup-row" key={f.id || i}><div><b>{f.lead || 'Lead'} · {f.date}{f.time ? ` | ${f.time}` : ''}</b><span>{f.note || 'Follow-up scheduled'}</span></div><em>{f.type || f.status || 'Pending'}</em></div>) : <p>No follow-ups scheduled.</p>}</div>}
          </div>

          <div className="ref-mini-history">
            <div className="ref-panel-title">Call History</div>
            {callHistory.slice(0,3).map((c,i)=><div className="ref-mini-row" key={c.id || i}><div><b>{c.time || c.endTime || '--'}</b><span>{c.number} · {c.duration}</span></div>{renderStatus(c.status)}</div>)}
            <button className="ref-view-all" onClick={() => setDetailTab('Call History')}>View All History</button>
          </div>
          <div className="ref-mini-history">
            <div className="ref-panel-title">Follow-ups</div>
            {followUps.slice(0,2).map((f,i)=><div className="ref-mini-follow" key={f.id || i}><b>{f.lead || 'Lead'} · {f.date}</b><span>{f.note || 'Follow-up scheduled'}</span><em>{f.type || f.status || 'Pending'}</em></div>)}
            <button className="ref-view-all" onClick={() => setDetailTab('Follow-ups')}>View All Follow-ups</button>
          </div>
        </div>
      </section>

      {showDialpad && (
        <DialpadModal
          onClose={() => setShowDialpad(false)}
          onDial={handleDialpadCall}
          canCall={canAgentCall()}
          busy={callState !== 'idle'}
        />
      )}

      {showCallInit && (
        <CallInitiationModal
          lead={activeLead}
          onClose={() => setShowCallInit(false)}
          onCall={handleInitiateCall}
          canCall={canAgentCall()}
        />
      )}

      {showOutcome && (
        <OutcomeModal lead={activeLead} onClose={() => setShowOutcome(false)} onSave={handleSaveOutcome} loading={savingOutcome} />
      )}
    </div>
  );
};

export default CallPanel;


