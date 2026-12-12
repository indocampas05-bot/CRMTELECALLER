
import React, { useEffect, useMemo, useState } from 'react';
import './Agreements.css';

import {
  FiPlus,
  FiSearch,
  FiEdit2,
  FiEye,
  FiSend,
  FiX,
  FiMail,
  FiMessageCircle,
  FiAlertCircle,
  FiRefreshCw
} from 'react-icons/fi';

import { agreementService } from '../../services/agreementService';
import AgreementFormModal from './AgreementFormModal';

const fmt = (s) => ({
  PENDING_APPROVAL: 'Pending Verification',
  RESUBMITTED: 'Pending Verification',
  DRAFT: 'Draft',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  SENT: 'Sent to Lead'
}[s] || String(s || 'DRAFT').replaceAll('_', ' '));

export default function Agreements() {
  const [items, setItems] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [query, setQuery] = useState('');

  const [editing, setEditing] = useState(null);
  const [sending, setSending] = useState(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [confirmChannel, setConfirmChannel] = useState('');
  const [shareError, setShareError] = useState('');
  const openSharing = (a) => {
    setConfirmChannel(''); setShareError('');
    setSending({...a, deliveryEmail:a.deliveryEmail ?? a.email ?? '', deliveryPhone:a.deliveryPhone ?? a.phone ?? ''});
  };

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  // LOAD AGREEMENTS AND TEMPLATES
  const load = async () => {
    setLoading(true);
    setError('');

    const [aRes, tRes] = await Promise.allSettled([
      agreementService.list(),
      agreementService.templates()
    ]);

    if (aRes.status === 'fulfilled') {
      setItems(Array.isArray(aRes.value) ? aRes.value : []);
    }

    if (tRes.status === 'fulfilled') {
      setTemplates(Array.isArray(tRes.value) ? tRes.value : []);
    }

    const failures = [aRes, tRes]
      .filter(r => r.status === 'rejected')
      .map(r => r.reason?.message)
      .filter(Boolean);

    if (failures.length) {
      setError(
        [...new Set(failures)].join(' ') +
        ' — check that the backend server / tunnel is running and reachable, then retry.'
      );
    }

    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  // SUBMIT FOR VERIFICATION
  const submit = async (id) => {
    try {
      const saved = await agreementService.submit(id);

      setItems(prev =>
        prev.map(x => x.id === id ? saved : x)
      );
    } catch (e) {
      setError(e.message || 'Unable to submit agreement');
    }
  };

  // PDF PREVIEW
  const openPdf = async (id) => {
    try {
      const url = await agreementService.pdfBlobUrl(id);

      window.open(
        url,
        '_blank',
        'noopener,noreferrer'
      );
    } catch (e) {
      setError(e.message || 'Unable to load PDF');
    }
  };

  const saveContacts = async () => {
    const a = sending;
    const saved = await agreementService.updateDeliveryContacts(a.id,a.deliveryEmail,a.deliveryPhone);
    setItems(prev=>prev.map(x=>x.id===saved.id?saved:x));
    setSending(saved);
    return saved;
  };

  const downloadApprovedPdf = async () => {
    setSharingBusy(true);setShareError('');
    try {
      const url = await agreementService.pdfBlobUrl(sending.id);
      const link = document.createElement('a');
      link.href=url; link.download=`${sending.agreementNo || 'Agreement'}.pdf`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    } catch(e) { setShareError(e.message || 'Unable to download PDF'); }
    finally { setSharingBusy(false); }
  };

  const share = async (channel) => {
    if(sharingBusy)return;
    let popup;
    if(channel==='WhatsApp') {
      popup=window.open('about:blank','_blank');
      if(!popup){setShareError('Allow popups to open WhatsApp.');return;}
      popup.opener=null;
    }
    setSharingBusy(true);setShareError('');setConfirmChannel('');
    try {
      const saved=await saveContacts();
      const target=channel==='Email'?saved.deliveryEmail:saved.deliveryPhone;
      if(!target)throw new Error(`Enter a valid ${channel} contact.`);
      const title=encodeURIComponent(saved.title || 'Approved Agreement');
      const message=encodeURIComponent(`Dear ${saved.clientName || 'Client'}, please find the approved agreement attached. Thank you.`);
      if(channel==='Email') window.location.href=`mailto:${encodeURIComponent(target)}?subject=${title}&body=${message}`;
      else popup.location.href=`https://wa.me/${target}?text=${message}`;
      setConfirmChannel(channel);
    } catch(e) {
      popup?.close(); setShareError(e.message || 'Unable to open sharing app');
    } finally {setSharingBusy(false);}
  };

  const confirmSent=async()=>{
    if(!confirmChannel||sharingBusy)return;
    setSharingBusy(true);setShareError('');
    try{
      const saved=await agreementService.send(sending.id,confirmChannel);
      setItems(prev=>prev.map(x=>x.id===saved.id?saved:x));
      setSending(saved);setConfirmChannel('');
    }catch(e){setShareError(e.message||'Unable to record delivery');}
    finally{setSharingBusy(false);}
  };

  // SEARCH FILTER
  const filtered = useMemo(() => {
    return items.filter(a =>
      [
        a.clientName,
        a.organization,
        a.title,
        a.agreementType,
        fmt(a.status)
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase())
    );
  }, [items, query]);

  return (
    <div className="agreements-page">

      {/* PAGE HEADER */}
      <div className="agr-header">

        <div>
          <h1 className="page-title">
            Agreements
          </h1>

          <p className="page-subtitle">
            Draft → Submit for Verification → Approved/Rejected → Send to Lead
          </p>
        </div>

        <button
          className="agr-btn-primary"
          onClick={() => setEditing('new')}
        >
          <FiPlus />
          New Agreement
        </button>

      </div>

      {/* ERROR MESSAGE */}
      {error && (
        <div className="agr-error-banner">

          <span>{error}</span>

          <button
            onClick={load}
            title="Retry"
            style={{ marginLeft: 8 }}
          >
            <FiRefreshCw />
            Retry
          </button>

          <button onClick={() => setError('')}>
            <FiX />
          </button>

        </div>
      )}

      {/* SEARCH TOOLBAR */}
      <div className="agr-toolbar">

        <div className="agr-search">
          <FiSearch />

          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search agreements"
          />
        </div>

      </div>

      {/* AGREEMENTS TABLE */}
      {loading ? (

        <div className="agr-empty">
          Loading...
        </div>

      ) : (

        <div className="agr-table-wrap">

          <table className="agr-table">

            <thead>
              <tr>
                <th>Client</th>
                <th>Category</th>
                <th>Title</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>

              {filtered.map(a => (

                <tr key={a.id}>

                  <td>
                    <b>{a.clientName}</b>

                    <div>{a.organization}</div>

                    {a.status === 'REJECTED' &&
                      a.rejectionReason && (
                        <small
                          style={{
                            display: 'block',
                            marginTop: 6
                          }}
                        >
                          <FiAlertCircle />
                          {' '}Rejected: {a.rejectionReason}
                        </small>
                      )}
                  </td>

                  <td>
                    {a.serviceType ||
                      templates.find(t => t.id === a.templateId)?.name ||
                      a.agreementType ||
                      a.templateId}
                  </td>

                  <td>{a.title}</td>

                  <td>
                    <span className="agr-status-pill">
                      {fmt(a.status)}
                    </span>
                  </td>

                  <td>

                    {['DRAFT', 'REJECTED'].includes(a.status) && (
                      <button
                        className="agr-icon-btn"
                        onClick={() => setEditing(a)}
                        title="Edit"
                      >
                        <FiEdit2 />
                      </button>
                    )}

                    <button
                      className="agr-icon-btn"
                      onClick={() => openPdf(a.id)}
                      title="Preview / Print"
                    >
                      <FiEye />
                    </button>

                    {['DRAFT', 'REJECTED'].includes(a.status) && (
                      <button
                        className="agr-icon-btn"
                        onClick={() => submit(a.id)}
                        title="Submit for Verification"
                      >
                        <FiSend />
                      </button>
                    )}

                    {['APPROVED','SENT'].includes(a.status) && (
                      <button
                        className="agr-icon-btn"
                        onClick={() => openSharing(a)}
                        title="Send to Lead"
                      >
                        <FiSend />
                      </button>
                    )}

                  </td>

                </tr>

              ))}

              {!filtered.length && (
                <tr>
                  <td colSpan="5" className="agr-empty">
                    No agreements found
                  </td>
                </tr>
              )}

            </tbody>

          </table>

        </div>
      )}

      {/* =====================================
          SEND APPROVED AGREEMENT MODAL
      ====================================== */}

      {sending && (

        <div
          className="agr-modal-overlay agr-send-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setSending(null);
            }
          }}
        >

          <div className="agr-modal-box agr-send-modal-box">

            {/* MODAL HEADER */}
            <div className="agr-modal-header">

              <span className="agr-modal-title">
                Send Approved Agreement
              </span>

              <button
                className="agr-modal-close"
                onClick={() => setSending(null)}
                aria-label="Close modal"
              >
                <FiX />
              </button>

            </div>

            {/* MODAL BODY */}
            <div className="agr-modal-body agr-send-modal-body">

              {/* CLIENT DETAILS */}
              <div className="agr-send-client">

                <span className="agr-send-avatar">
                  {(sending.clientName || 'C')
                    .charAt(0)
                    .toUpperCase()}
                </span>

                <div>
                  <b>{sending.clientName || 'Client'}</b>

                  <small>
                    {sending.organization || 'Client'}
                  </small>
                </div>

              </div>

              {/* DESCRIPTION */}
              <p className="agr-send-description">
                Your agreement has been approved.
                Choose how you would like to share
                the approved agreement with this client.
              </p>

              {shareError && <div role="alert" className="agr-share-error">{shareError}</div>}
              <div className="agr-delivery-fields">
                <label>Email address<input type="email" value={sending.deliveryEmail ?? sending.email ?? ''} disabled={sharingBusy || !!confirmChannel} onChange={e=>setSending(v=>({...v,deliveryEmail:e.target.value}))}/></label>
                <label>WhatsApp number<input type="tel" value={sending.deliveryPhone ?? sending.phone ?? ''} disabled={sharingBusy || !!confirmChannel} placeholder="+91 9876543210" onChange={e=>setSending(v=>({...v,deliveryPhone:e.target.value}))}/></label>
              </div>
              <button className="agr-btn-outline" disabled={sharingBusy || !!confirmChannel} onClick={async()=>{setSharingBusy(true);setShareError('');try{await saveContacts();}catch(e){setShareError(e.message);}finally{setSharingBusy(false);}}}>Save delivery contacts</button>
              <p className="agr-send-description">Download the approved PDF, open WhatsApp or your email composer, attach the file, and send. Confirm only after the message is sent. The approved agreement content is not changed.</p>
              <button className="agr-btn-outline" disabled={sharingBusy} onClick={downloadApprovedPdf}>Download approved PDF</button>
              <div className="agr-form-actions agr-send-actions">
                <button className="agr-btn-outline" onClick={()=>share('WhatsApp')} disabled={sharingBusy || !!confirmChannel}><FiMessageCircle/> Open WhatsApp</button>
                <button className="agr-btn-primary" onClick={()=>share('Email')} disabled={sharingBusy || !!confirmChannel}><FiMail/> Open Email</button>
              </div>
              {confirmChannel && <div className="agr-delivery-confirm"><p>Have you sent the PDF using {confirmChannel}?</p><button className="agr-btn-primary" disabled={sharingBusy} onClick={confirmSent}>Confirm sent</button><button className="agr-btn-outline" disabled={sharingBusy} onClick={()=>setConfirmChannel('')}>Not yet</button></div>}
            </div>

          </div>

        </div>
      )}

      {/* =====================================
          CREATE / EDIT AGREEMENT MODAL
      ====================================== */}

      {editing && (

        <AgreementFormModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved, closeModal = false) => {

            setItems(prev => {

              const exists = prev.some(
                x => x.id === saved.id
              );

              return exists
                ? prev.map(x =>
                    x.id === saved.id ? saved : x
                  )
                : [saved, ...prev];

            });

            if (closeModal) {
              setEditing(null);
            }

          }}
        />

      )}

    </div>
  );
}
