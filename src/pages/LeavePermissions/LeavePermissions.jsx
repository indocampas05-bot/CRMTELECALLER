import React, { useEffect, useMemo, useRef, useState } from 'react';
import './LeavePermissions.css';
import { createPortal } from 'react-dom';
import { FiCalendar, FiClock, FiCheckCircle, FiXCircle, FiSend, FiPaperclip, FiTrash2, FiUser, FiBriefcase, FiBell, FiX, FiRefreshCw, FiList } from 'react-icons/fi';
import leavePermissionService from '../../services/leavePermissionService';

const initialLeave = { leaveType: 'annual', fromDate: '', toDate: '', reason: '', attachment: null, days: 0 };
const initialPermission = { date: '', permissionType: '1_HOUR', fromTime: '', toTime: '', reason: '', duration: '' };

const LeavePermissions = () => {
  const [activeTab, setActiveTab] = useState('apply-leave');
  const [requests, setRequests] = useState([]);
  const [summary, setSummary] = useState(null);
  const [leaveForm, setLeaveForm] = useState(initialLeave);
  const [permissionForm, setPermissionForm] = useState(initialPermission);
  const [editingRequest, setEditingRequest] = useState(null);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [showNotification, setShowNotification] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [notificationType, setNotificationType] = useState('success');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [requestFilter, setRequestFilter] = useState('All');
  useEffect(()=>{if(!selectedRequest)return;const close=e=>{if(e.key==='Escape')setSelectedRequest(null);};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close);},[selectedRequest]);
  const fileInputRef = useRef(null);
  const todayStr = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

  const notify = (message, type = 'success') => {
    setNotificationMessage(message); setNotificationType(type); setShowNotification(true);
    setTimeout(() => setShowNotification(false), 3000);
  };

  const load = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const [list, stats] = await Promise.all([leavePermissionService.getMine(), leavePermissionService.getSummary()]);
      setRequests(Array.isArray(list) ? list : []); setSummary(stats || {});
    } catch (e) { if (!silent) notify(e.message, 'error'); }
    finally { if (!silent) setLoading(false); }
  };
  useEffect(() => { load(); const timer = setInterval(()=>load(true), 15000); return () => clearInterval(timer); }, []);

  const calculateWorkingDays = (start, end) => {
    if (!start || !end) return 0;
    const a = new Date(start), b = new Date(end); let count = 0;
    for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) if (d.getDay() !== 0) count++;
    return count;
  };
  useEffect(() => setLeaveForm(f => ({ ...f, days: calculateWorkingDays(f.fromDate, f.toDate) })), [leaveForm.fromDate, leaveForm.toDate]);
  useEffect(() => {
    if (!permissionForm.fromTime || !permissionForm.toTime) return;
    const from = new Date(`1970-01-01T${permissionForm.fromTime}:00`), to = new Date(`1970-01-01T${permissionForm.toTime}:00`);
    if (to > from) { const mins = (to - from) / 60000; setPermissionForm(f => ({ ...f, duration: `${Math.floor(mins / 60)}h ${mins % 60 ? `${mins % 60}m` : ''}`.trim() })); } else {setPermissionForm(f=>({...f,duration:''}));}
  }, [permissionForm.fromTime, permissionForm.toTime]);

  const resetForms = () => { setLeaveForm(initialLeave); setPermissionForm(initialPermission); setEditingRequest(null); };

  const submitLeave = async e => {
    e.preventDefault();
    if (!leaveForm.days) return notify('Select valid From and To dates.', 'error');
    if (!summary && !editingRequest) return notify('Leave balance is not available. Refresh first.', 'error');
    if (leaveForm.days > Number(summary?.remainingLeave ?? 0) && !editingRequest) return notify('Insufficient leave balance.', 'error');
    const payload = { type: 'Leave', leaveType: ({ annual: 'Annual Leave', sick: 'Sick Leave', casual: 'Casual Leave', personal: 'Personal Leave', medical: 'Medical Leave', unpaid: 'Unpaid Leave', half: 'Half-day', morning: 'Morning Leave', afternoon: 'Afternoon Leave' })[leaveForm.leaveType], fromDate: leaveForm.fromDate, toDate: leaveForm.toDate, reason: leaveForm.reason, duration: `${leaveForm.days} Days` };
    try {
      setSaving(true);
      if (editingRequest) await leavePermissionService.update(editingRequest.id, payload); else await leavePermissionService.create(payload);
      notify(editingRequest ? 'Leave request updated.' : 'Leave request submitted.'); resetForms(); setActiveTab('my-requests'); await load();
    } catch (e2) { notify(e2.message, 'error'); } finally { setSaving(false); }
  };

  useEffect(() => {
    const presets = { '1_HOUR': 60, '2_HOURS': 120, 'HALF_DAY': 240 };
    const mins = presets[permissionForm.permissionType];
    if (!mins || !permissionForm.fromTime) return;
    const [h,m]=permissionForm.fromTime.split(':').map(Number);
    const end=h*60+m+mins;
    const eh=Math.floor(end/60)%24, em=end%60;
    setPermissionForm(f=>({...f,toTime:`${String(eh).padStart(2,'0')}:${String(em).padStart(2,'0')}`}));
  }, [permissionForm.permissionType, permissionForm.fromTime]);

  const submitPermission = async e => {
    e.preventDefault();
    if (!permissionForm.date || !permissionForm.fromTime || !permissionForm.toTime || permissionForm.toTime <= permissionForm.fromTime) return notify('Complete all fields and choose an end time after the start time.', 'error');
    const payload = { type: 'Permission', permissionType: permissionForm.permissionType, date: permissionForm.date, fromTime: permissionForm.fromTime, toTime: permissionForm.toTime, reason: permissionForm.reason, duration: permissionForm.duration };
    try {
      setSaving(true);
      if (editingRequest) await leavePermissionService.update(editingRequest.id, payload); else await leavePermissionService.create(payload);
      notify(editingRequest ? 'Permission request updated.' : 'Permission request submitted.'); resetForms(); setActiveTab('my-requests'); await load();
    } catch (e2) { notify(e2.message, 'error'); } finally { setSaving(false); }
  };

  const edit = r => {
    setEditingRequest(r);
    if (r.type === 'Leave') { const lt = (r.leaveType || '').toLowerCase(); setLeaveForm({ ...initialLeave, leaveType: lt.includes('morning') ? 'morning' : lt.includes('afternoon') ? 'afternoon' : lt.includes('half') ? 'half' : lt.includes('sick') ? 'sick' : lt.includes('casual') ? 'casual' : lt.includes('medical') ? 'medical' : lt.includes('personal') ? 'personal' : lt.includes('unpaid') ? 'unpaid' : 'annual', fromDate: r.fromDate || '', toDate: r.toDate || '', reason: r.reason || '', days: parseInt(r.duration) || 0 }); setActiveTab('apply-leave'); }
    else { setPermissionForm({ ...initialPermission, date: r.date || '', permissionType: r.permissionType || 'CUSTOM', fromTime: r.fromTime || '', toTime: r.toTime || '', reason: r.reason || '', duration: r.duration || '' }); setActiveTab('apply-permission'); }
  };

  const remove = async id => { if (!window.confirm('Delete this pending request?')) return; try { await leavePermissionService.remove(id); notify('Request deleted.'); await load(); } catch (e) { notify(e.message, 'error'); } };
  const statusIcon = s => s === 'Approved' ? <FiCheckCircle size={14}/> : s === 'Rejected' ? <FiXCircle size={14}/> : <FiClock size={14}/>;
  const workingDaysThisMonth = useMemo(() => calculateWorkingDays(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0,10), new Date(new Date().getFullYear(), new Date().getMonth()+1, 0).toISOString().slice(0,10)), []);

  const shownRequests = requests.filter(r => requestFilter === 'All' || r.status === requestFilter);
  const chooseTab = tab => {
    if (saving || tab === activeTab) return;
    if (editingRequest) resetForms();
    setActiveTab(tab);
  };
  return <div className="lp-page lp-refined">
    {showNotification && <div role={notificationType==='error'?'alert':'status'} className={`lp-notification-toast ${notificationType}`}>{notificationMessage}</div>}
    <div className="lp-header"><div><h1 className="lp-title">Leave &amp; Permissions</h1><p className="lp-subtitle">Manage time off and track approval status.</p></div><button className="lp-btn-icon" onClick={()=>load()} disabled={loading}><FiRefreshCw size={16}/> Refresh</button></div>
    <div className="lp-summary-grid">
      <Summary tone="wine" label="Leave Balance" value={`${summary?.remainingLeave ?? "—"}/${summary?.totalLeave ?? "—"}`} icon={<FiCalendar/>}/>
      <Summary tone="blue" label="Leave Taken" value={summary?.usedLeave ?? "—"} icon={<FiBriefcase/>}/>
      <Summary tone="green" label="Approved Permissions" value={summary?.approvedPermissions ?? "—"} icon={<FiClock/>}/>
      <Summary tone="slate" label="Working Days" value={workingDaysThisMonth} icon={<FiUser/>}/>
      <Summary tone="amber" label="Pending Requests" value={summary?.pendingRequests ?? "—"} icon={<FiClock/>}/>
    </div>
    <div className="lp-tabs" role="tablist" aria-label="Leave and permission requests">
      <button className={`lp-tab ${activeTab==='apply-leave'?'active':''}`} role="tab" aria-selected={activeTab==='apply-leave'} disabled={saving} onClick={()=>chooseTab('apply-leave')}><FiCalendar size={17}/> Apply Leave</button>
      <button className={`lp-tab ${activeTab==='apply-permission'?'active':''}`} role="tab" aria-selected={activeTab==='apply-permission'} disabled={saving} onClick={()=>chooseTab('apply-permission')}><FiClock size={17}/> Apply Permission</button>
      <button className={`lp-tab ${activeTab==='my-requests'?'active':''}`} role="tab" aria-selected={activeTab==='my-requests'} disabled={saving} onClick={()=>chooseTab('my-requests')}><FiList size={17}/> My Requests</button>
    </div>
    <div className="lp-content">
      {activeTab==='apply-leave' && <section className="lp-form-section"><h3>{editingRequest?'Edit Leave Request':'Apply Leave'}</h3><form onSubmit={submitLeave}><div className="lp-form-grid">
        <Field label="Leave Type"><select value={leaveForm.leaveType} onChange={e=>setLeaveForm({...leaveForm,leaveType:e.target.value})}><option value="annual">Annual Leave</option><option value="sick">Sick Leave</option><option value="casual">Casual Leave</option><option value="personal">Personal Leave</option><option value="medical">Medical Leave</option><option value="unpaid">Unpaid Leave</option><option value="half">Half-day Leave</option><option value="morning">Morning Leave</option><option value="afternoon">Afternoon Leave</option></select></Field>
        <Field label="From Date"><input type="date" min={todayStr} value={leaveForm.fromDate} onChange={e=>setLeaveForm({...leaveForm,fromDate:e.target.value})} required/></Field>
        <Field label="To Date"><input type="date" min={leaveForm.fromDate||todayStr} value={leaveForm.toDate} onChange={e=>setLeaveForm({...leaveForm,toDate:e.target.value})} required/></Field>
        <Field tone="slate" label="Working Days"><input readOnly value={leaveForm.days||0} className="lp-input-readonly"/></Field>
        <Field label="Reason" wide><textarea rows="3" value={leaveForm.reason} onChange={e=>setLeaveForm({...leaveForm,reason:e.target.value})} required placeholder="Enter reason..."/></Field>
        
      </div><div className="lp-form-actions"><button type="button" className="lp-btn-outline" onClick={resetForms}>Cancel</button><button className="lp-btn-primary" disabled={saving}><FiSend/> {saving?'Saving...':editingRequest?'Update Leave':'Submit Leave'}</button></div></form></section>}
      {activeTab==='apply-permission' && <section className="lp-form-section"><h3>{editingRequest?'Edit Permission Request':'Apply Permission'}</h3><form onSubmit={submitPermission}><div className="lp-form-grid">
        <Field label="Permission Type"><select value={permissionForm.permissionType} onChange={e=>setPermissionForm({...permissionForm,permissionType:e.target.value})}><option value="1_HOUR">1 Hour</option><option value="2_HOURS">2 Hours</option><option value="CUSTOM">Custom</option><option value="HALF_DAY">Half Day</option></select></Field><Field label="Date"><input type="date" min={todayStr} value={permissionForm.date} onChange={e=>setPermissionForm({...permissionForm,date:e.target.value})} required/></Field><Field label="From Time"><input type="time" value={permissionForm.fromTime} onChange={e=>setPermissionForm({...permissionForm,fromTime:e.target.value})} required/></Field><Field label="To Time"><input type="time" value={permissionForm.toTime} onChange={e=>setPermissionForm({...permissionForm,toTime:e.target.value})} required/></Field><Field label="Duration"><input readOnly value={permissionForm.duration} className="lp-input-readonly"/></Field><Field label="Reason" wide><textarea rows="3" value={permissionForm.reason} onChange={e=>setPermissionForm({...permissionForm,reason:e.target.value})} required placeholder="Enter reason..."/></Field>
      </div><div className="lp-form-actions"><button type="button" className="lp-btn-outline" onClick={resetForms}>Cancel</button><button className="lp-btn-primary" disabled={saving}><FiSend/> {saving?'Saving...':editingRequest?'Update Permission':'Submit Permission'}</button></div></form></section>}
      {activeTab==='my-requests' && <section className="lp-form-section"><div className="lp-section-header"><h3>My Requests</h3><div className="lp-request-tools"><label htmlFor="lp-request-filter">Status</label><select id="lp-request-filter" value={requestFilter} onChange={e=>setRequestFilter(e.target.value)}>{['All','Pending','Approved','Rejected'].map(status=><option key={status}>{status}</option>)}</select><button className="lp-btn-outline" onClick={()=>load()} disabled={loading}><FiRefreshCw/> Refresh</button></div></div>{loading?<div className="lp-skeleton" aria-label="Loading requests"><span/><span/><span/></div>:!shownRequests.length?<div className="lp-empty-state"><FiCalendar size={30}/><strong>No {requestFilter==='All'?'':requestFilter.toLowerCase()+' '}requests</strong><p>Requests will appear here after submission.</p></div>:<div className="lp-table-wrap"><table className="lp-table"><thead><tr><th>Type</th><th>Period</th><th>Duration</th><th>Reason</th><th>Status</th><th>Submitted</th><th>Actions</th></tr></thead><tbody>{shownRequests.map(r=><tr key={r.id}><td>{r.type}</td><td>{r.type==='Leave'?`${r.fromDate} → ${r.toDate}`:`${r.date} ${r.fromTime} → ${r.toTime}`}</td><td>{r.duration||'-'}</td><td>{r.reason||'-'}</td><td><span className={`lp-status ${String(r.status).toLowerCase()}`}>{statusIcon(r.status)} {r.status}</span>{r.rejectionReason&&<small className="lp-rejection">{r.rejectionReason}</small>}</td><td>{r.submittedAt?formatStamp(r.submittedAt):'-'}</td><td>{r.status==='Pending'?<><button className="lp-action-btn" onClick={()=>edit(r)}>Edit</button><button className="lp-action-btn danger" onClick={()=>remove(r.id)}><FiTrash2/></button></>:<button className="lp-action-btn" onClick={()=>setSelectedRequest(r)}>View</button>}</td></tr>)}</tbody></table></div>}</section>}
    </div>
    {selectedRequest && createPortal(<div className="lp-detail-backdrop" onClick={()=>setSelectedRequest(null)}>
      <section className="lp-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="lp-detail-title" onClick={e=>e.stopPropagation()}>
        <header><div><small>LEAVE & PERMISSIONS</small><h2 id="lp-detail-title">Request details</h2></div><button type="button" className="lp-detail-close" aria-label="Close request" autoFocus onClick={()=>setSelectedRequest(null)}><FiX/></button></header>
        <div className="lp-detail-body">
          <div className="lp-detail-summary"><span>{selectedRequest.type} request</span><span className={`lp-detail-status ${String(selectedRequest.status).toLowerCase()}`}>{statusIcon(selectedRequest.status)} {selectedRequest.status || 'Unknown'}</span></div>
          <dl className="lp-detail-grid">
            <div><dt>Request type</dt><dd>{selectedRequest.leaveType || selectedRequest.permissionType || selectedRequest.type || '—'}</dd></div>
            <div><dt>Duration</dt><dd>{selectedRequest.duration || '—'}</dd></div>
            <div><dt>{selectedRequest.type==='Leave'?'From date':'Date'}</dt><dd>{selectedRequest.fromDate || selectedRequest.date || '—'}</dd></div>
            <div><dt>{selectedRequest.type==='Leave'?'To date':'Time'}</dt><dd>{selectedRequest.type==='Leave'?(selectedRequest.toDate||'—'):`${selectedRequest.fromTime||'—'} – ${selectedRequest.toTime||'—'}`}</dd></div>
            <div><dt>Submitted on</dt><dd>{formatStamp(selectedRequest.submittedAt)}</dd></div>
            <div><dt>Reviewed on</dt><dd>{formatStamp(selectedRequest.reviewedAt || selectedRequest.approvalDateTime)}</dd></div>
            <div><dt>Reviewed by</dt><dd>{selectedRequest.reviewedBy || selectedRequest.approvedBy || '—'}</dd></div>
          </dl>
          <div className="lp-detail-note"><small>Reason</small><p>{selectedRequest.reason || '—'}</p></div>
          {selectedRequest.rejectionReason && <div className="lp-detail-note rejected"><small>Rejection reason</small><p>{selectedRequest.rejectionReason}</p></div>}
        </div><footer><button type="button" onClick={()=>setSelectedRequest(null)}>Close</button></footer>
      </section></div>,document.body)}

  </div>;
};

const formatStamp = v => v ? new Date(v).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"}) : "—";
const Summary=({label,value,icon,tone})=><div className={`lp-summary-card lp-tone-${tone}`}><div className="lp-summary-icon">{icon}</div><div className="lp-summary-content"><div className="lp-summary-label">{label}</div><div className="lp-summary-value">{value}</div></div></div>;
const Field=({label,children,wide})=>{
  const id=React.useId();
  return <div className={`lp-form-group ${wide?'lp-field-wide':''}`}><label htmlFor={id}>{label}</label>{React.cloneElement(children,{id})}</div>;
};
export default LeavePermissions;
