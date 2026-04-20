import React from 'react';
import { Invoice } from '../../types';
import { useContent } from '../../context/ContentContext';

interface Props {
    invoice: Invoice;
    onClose: () => void;
}

const STATUS_INFO: Record<string, { label: string; cls: string }> = {
    paid:      { label: 'PAID',      cls: 'bg-green-100 text-green-700' },
    unpaid:    { label: 'UNPAID',    cls: 'bg-amber-100 text-amber-700' },
    overdue:   { label: 'OVERDUE',   cls: 'bg-red-100 text-red-700' },
    cancelled: { label: 'CANCELLED', cls: 'bg-gray-100 text-gray-500' },
};

const InvoiceModal: React.FC<Props> = ({ invoice, onClose }) => {
    const { content } = useContent();
    const logoUrl   = content.global?.navigation?.logoUrl || '';
    const logoText  = content.global?.navigation?.logoText || 'Eccohost';
    const email     = content.global?.footer?.email || 'support@eccohost.com';
    const phone     = content.global?.footer?.phone || '';
    const address   = content.global?.footer?.address || '';
    const status    = STATUS_INFO[invoice.status] || STATUS_INFO.unpaid;
    const issueDate = new Date(invoice.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const handleDownloadPDF = () => {
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`<!DOCTYPE html>
<html><head>
<meta charset="utf-8">
<title>Invoice ${invoice.invoiceNumber} — ${logoText}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,'Helvetica Neue',Arial,sans-serif;color:#182035;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
@page{margin:16mm;size:A4}
.wrap{max-width:720px;margin:0 auto;padding:48px 40px}
.header{display:flex;justify-content:space-between;align-items:center;margin-bottom:0}
.logo-area{display:flex;align-items:center;gap:12px}
.logo-icon{width:48px;height:48px;background:#41D067;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:900;color:#fff;text-align:center;line-height:48px}
.logo-text{font-size:26px;font-weight:900;color:#182035;letter-spacing:-0.5px}
.inv-number-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#94a3b8;text-align:right;margin-bottom:4px}
.inv-number{font-size:28px;font-weight:900;color:#182035;text-align:right}
.accent-bar{height:4px;background:linear-gradient(90deg,#41D067 0%,#182035 100%);border-radius:2px;margin:24px 0 32px}
.two-col{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-bottom:32px}
.meta-label{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#94a3b8;margin-bottom:6px}
.meta-val{font-size:15px;font-weight:600;color:#182035}
.meta-val.lg{font-size:20px;font-weight:800}
.status-badge{display:inline-block;padding:4px 14px;border-radius:20px;font-size:11px;font-weight:700;letter-spacing:1px;background:${invoice.status === 'paid' ? '#dcfce7' : invoice.status === 'overdue' ? '#fee2e2' : '#fef3c7'};color:${invoice.status === 'paid' ? '#15803d' : invoice.status === 'overdue' ? '#dc2626' : '#d97706'}}
.right-meta{display:flex;flex-direction:column;gap:14px}
.right-row{display:flex;justify-content:space-between;font-size:14px;color:#64748b}
.right-row span:last-child{font-weight:600;color:#182035}
table{width:100%;border-collapse:collapse;margin-bottom:24px}
thead tr{background:linear-gradient(135deg,#182035 0%,#1e2d4a 100%)}
thead th{padding:12px 16px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:rgba(255,255,255,0.7);text-align:left}
thead th:last-child{text-align:right}
tbody tr:nth-child(even){background:#f8fafc}
tbody td{padding:14px 16px;font-size:14px;color:#182035;border-bottom:1px solid #f1f5f9}
tbody td:last-child{text-align:right;font-weight:600}
.totals-wrap{display:flex;justify-content:flex-end;margin-bottom:28px}
.totals-box{min-width:260px;background:#f8fafc;border-radius:14px;padding:20px}
.t-row{display:flex;justify-content:space-between;font-size:14px;color:#64748b;padding:5px 0}
.t-row span:last-child{font-weight:600;color:#182035}
.t-total{border-top:2px solid #e2e8f0;margin-top:10px;padding-top:14px;display:flex;justify-content:space-between;align-items:center}
.t-total span:first-child{font-size:16px;font-weight:800;color:#182035}
.t-total span:last-child{font-size:26px;font-weight:900;color:#41D067}
.note-box{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 18px;margin-bottom:28px;font-size:13px;color:#166534}
.footer{border-top:1px solid #e2e8f0;padding-top:24px;display:flex;justify-content:space-between;align-items:flex-end}
.footer-info{font-size:12px;color:#94a3b8;line-height:1.8}
.footer-info strong{font-size:14px;font-weight:800;color:#182035;display:block;margin-bottom:2px}
.thank-you{font-size:14px;font-weight:700;color:#41D067}
</style>
</head><body>
<div class="wrap">
  <div class="header">
    <div class="logo-area">
      ${logoUrl ? `<img src="${logoUrl}" style="height:48px;width:auto;">` : `<div class="logo-icon">${logoText[0]}</div>`}
      <span class="logo-text">${logoText}</span>
    </div>
    <div>
      <div class="inv-number-label">Invoice</div>
      <div class="inv-number">${invoice.invoiceNumber}</div>
    </div>
  </div>
  <div class="accent-bar"></div>
  <div class="two-col">
    <div>
      <div class="meta-label">Billed To</div>
      <div class="meta-val lg" style="margin-bottom:16px">${invoice.clientName}</div>
      <div class="meta-label">Status</div>
      <span class="status-badge">${status.label}</span>
    </div>
    <div class="right-meta">
      <div class="right-row"><span>Issue Date</span><span>${issueDate}</span></div>
      <div class="right-row"><span>Due Date</span><span style="color:${invoice.status === 'overdue' ? '#dc2626' : '#182035'}">${invoice.dueDate}</span></div>
      ${invoice.paidDate ? `<div class="right-row"><span>Paid On</span><span style="color:#16a34a">${invoice.paidDate}</span></div>` : ''}
    </div>
  </div>
  <table>
    <thead><tr><th>Description</th><th>Amount</th></tr></thead>
    <tbody>
      ${invoice.items.map(item => `<tr><td>${item.description}</td><td>$${item.amount.toFixed(2)}</td></tr>`).join('')}
    </tbody>
  </table>
  <div class="totals-wrap">
    <div class="totals-box">
      <div class="t-row"><span>Subtotal</span><span>$${invoice.total.toFixed(2)}</span></div>
      <div class="t-row"><span>Tax (0%)</span><span>$0.00</span></div>
      <div class="t-total"><span>Total Due</span><span>$${invoice.total.toFixed(2)}</span></div>
    </div>
  </div>
  ${invoice.notes ? `<div class="note-box"><strong>Note:</strong> ${invoice.notes}</div>` : ''}
  <div class="footer">
    <div class="footer-info">
      <strong>${logoText}</strong>
      ${email ? email + '<br>' : ''}${phone ? phone + '<br>' : ''}${address || ''}
    </div>
    <div class="thank-you">Thank you for your business!</div>
  </div>
</div>
</body></html>`);
        win.document.close();
        win.focus();
        setTimeout(() => { win.print(); win.close(); }, 400);
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>

                <div className="rounded-t-2xl px-8 py-6 flex items-center justify-between" style={{ background: 'linear-gradient(135deg, #182035 0%, #1e2d4a 100%)' }}>
                    <div className="flex items-center gap-3">
                        {logoUrl ? (
                            <img src={logoUrl} alt={logoText} className="h-10 w-auto object-contain" />
                        ) : (
                            <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center font-extrabold text-white text-xl flex-shrink-0">
                                {logoText[0]}
                            </div>
                        )}
                        <span className="text-white font-extrabold text-xl tracking-tight">{logoText}</span>
                    </div>
                    <div className="text-right">
                        <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest mb-1">Invoice</p>
                        <p className="text-white text-2xl font-extrabold">{invoice.invoiceNumber}</p>
                    </div>
                </div>

                <div style={{ height: '4px', background: 'linear-gradient(90deg, #41D067 0%, #182035 100%)' }}></div>

                <div className="p-8">
                    <div className="grid grid-cols-2 gap-8 mb-8">
                        <div className="space-y-4">
                            <div>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">Billed To</p>
                                <p className="text-xl font-extrabold text-secondary">{invoice.clientName}</p>
                            </div>
                            <div>
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">Status</p>
                                <span className={`inline-flex items-center text-xs font-bold px-3 py-1.5 rounded-full ${status.cls}`}>
                                    {status.label}
                                </span>
                            </div>
                        </div>
                        <div className="space-y-3 text-sm">
                            <div className="flex justify-between items-center">
                                <span className="text-gray-400">Issue Date</span>
                                <span className="font-semibold text-secondary">{issueDate}</span>
                            </div>
                            <div className="flex justify-between items-center">
                                <span className="text-gray-400">Due Date</span>
                                <span className={`font-semibold ${invoice.status === 'overdue' ? 'text-red-600' : 'text-secondary'}`}>{invoice.dueDate}</span>
                            </div>
                            {invoice.paidDate && (
                                <div className="flex justify-between items-center">
                                    <span className="text-gray-400">Paid On</span>
                                    <span className="font-semibold text-green-600">{invoice.paidDate}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="rounded-xl overflow-hidden border border-gray-100 mb-6">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: 'linear-gradient(135deg, #182035 0%, #1e2d4a 100%)' }}>
                                    <th className="text-left px-5 py-3.5 text-white/60 text-[10px] font-bold uppercase tracking-widest">Description</th>
                                    <th className="text-right px-5 py-3.5 text-white/60 text-[10px] font-bold uppercase tracking-widest">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {invoice.items.map((item, idx) => (
                                    <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}>
                                        <td className="px-5 py-4 text-gray-700">{item.description}</td>
                                        <td className="px-5 py-4 text-right font-semibold text-secondary">${item.amount.toFixed(2)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <div className="flex justify-end mb-6">
                        <div className="bg-gray-50 rounded-2xl p-5 min-w-[230px] border border-gray-100">
                            <div className="flex justify-between text-sm mb-2">
                                <span className="text-gray-400">Subtotal</span>
                                <span className="font-semibold text-secondary">${invoice.total.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between text-sm mb-3">
                                <span className="text-gray-400">Tax (0%)</span>
                                <span className="font-semibold text-secondary">$0.00</span>
                            </div>
                            <div className="border-t border-gray-200 pt-3 flex justify-between items-center">
                                <span className="font-extrabold text-secondary text-base">Total Due</span>
                                <span className="text-2xl font-extrabold text-primary">${invoice.total.toFixed(2)}</span>
                            </div>
                        </div>
                    </div>

                    {invoice.notes && (
                        <div className="bg-blue-50 border border-blue-100 rounded-xl px-5 py-4 mb-6 text-sm text-blue-800">
                            <i className="fas fa-info-circle mr-2 text-blue-400"></i>
                            <strong>Note:</strong> {invoice.notes}
                        </div>
                    )}

                    <div className="flex items-end justify-between pt-6 border-t border-gray-100">
                        <div>
                            <p className="font-extrabold text-secondary mb-0.5">{logoText}</p>
                            <p className="text-xs text-gray-400 leading-relaxed">
                                {email}{phone && <><br />{phone}</>}{address && <><br />{address}</>}
                            </p>
                        </div>
                        <p className="text-sm font-bold text-primary">Thank you for your business!</p>
                    </div>
                </div>

                <div className="px-8 py-5 border-t border-gray-100 bg-gray-50/60 rounded-b-2xl flex items-center gap-3 flex-wrap">
                    <button
                        onClick={handleDownloadPDF}
                        className="flex items-center gap-2 bg-secondary hover:bg-secondary/90 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm">
                        <i className="fas fa-file-pdf"></i>
                        Download PDF
                    </button>
                    <button
                        onClick={() => window.print()}
                        className="flex items-center gap-2 border border-gray-200 bg-white text-gray-600 hover:bg-gray-100 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all">
                        <i className="fas fa-print"></i>
                        Print
                    </button>
                    <button
                        onClick={onClose}
                        className="ml-auto flex items-center gap-2 bg-white border border-gray-200 text-gray-600 hover:bg-gray-50 font-semibold px-5 py-2.5 rounded-xl text-sm transition-all">
                        <i className="fas fa-times"></i>
                        Close
                    </button>
                </div>
            </div>
        </div>
    );
};

export default InvoiceModal;
