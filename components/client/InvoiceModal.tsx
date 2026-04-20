import React, { useState } from 'react';
import { Invoice } from '../../types';
import { useContent } from '../../context/ContentContext';
import { useAdminCurrency } from '../../utils/useAdminCurrency';

interface Props {
    invoice: Invoice;
    onClose: () => void;
}

const STATUS_INFO: Record<string, { label: string; cls: string; color: string; bg: string }> = {
    paid:      { label: 'PAID',      cls: 'bg-green-100 text-green-700',  color: '#15803d', bg: '#dcfce7' },
    unpaid:    { label: 'UNPAID',    cls: 'bg-amber-100 text-amber-700',  color: '#d97706', bg: '#fef3c7' },
    overdue:   { label: 'OVERDUE',   cls: 'bg-red-100 text-red-700',      color: '#dc2626', bg: '#fee2e2' },
    cancelled: { label: 'CANCELLED', cls: 'bg-gray-100 text-gray-500',    color: '#6b7280', bg: '#f3f4f6' },
};

const InvoiceModal: React.FC<Props> = ({ invoice, onClose }) => {
    const ac = useAdminCurrency();
    const { content } = useContent();
    const [downloading, setDownloading] = useState(false);
    const logoUrl  = content.global?.navigation?.logoUrl || '';
    const logoText = content.global?.navigation?.logoText || 'Eccohost';
    const email    = content.global?.footer?.email || 'support@eccohost.com';
    const phone    = content.global?.footer?.phone || '';
    const address  = content.global?.footer?.address || '';
    const status   = STATUS_INFO[invoice.status] || STATUS_INFO.unpaid;
    const issueDate = new Date(invoice.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const handleDownloadPDF = async () => {
        if (downloading) return;
        setDownloading(true);
        try {
            const [{ default: jsPDF }, { default: html2canvas }] = await Promise.all([
                import('jspdf'),
                import('html2canvas'),
            ]);

            // Fetch the logo via our server-side proxy to get a base64 data URL.
            // This avoids CORS restrictions that prevent html2canvas from drawing
            // cross-origin images onto its canvas.
            let logoBase64 = '';
            if (logoUrl) {
                try {
                    const proxyUrl = `/api/proxy-image?url=${encodeURIComponent(logoUrl)}`;
                    const resp = await fetch(proxyUrl);
                    if (resp.ok) {
                        const blob = await resp.blob();
                        logoBase64 = await new Promise<string>((resolve, reject) => {
                            const reader = new FileReader();
                            reader.onload = () => resolve(reader.result as string);
                            reader.onerror = reject;
                            reader.readAsDataURL(blob);
                        });
                    }
                } catch {
                    logoBase64 = '';
                }
            }

            const logoHtml = logoBase64
                ? `<img src="${logoBase64}" style="height:44px;width:auto;display:block" alt="${logoText}">`
                : `<div style="display:flex;align-items:center;gap:10px"><div style="width:40px;height:40px;background:#41D067;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:900;color:#fff;text-align:center;line-height:40px">${logoText[0]}</div><span style="font-size:22px;font-weight:900;color:#182035">${logoText}</span></div>`;

            const itemsHtml = invoice.items.map((item, i) =>
                `<tr style="background:${i % 2 === 0 ? '#ffffff' : '#fafbfc'}">
                   <td style="padding:13px 16px;font-size:14px;color:#374151;border-bottom:1px solid #f0f2f5">${item.description}</td>
                   <td style="padding:13px 16px;font-size:14px;color:#182035;font-weight:600;text-align:right;border-bottom:1px solid #f0f2f5">${ac.format(item.amount)}</td>
                 </tr>`
            ).join('');

            const billToLines = [
                invoice.clientName ? `<div style="font-size:15px;font-weight:700;color:#182035;line-height:1.8">${invoice.clientName}</div>` : '',
                invoice.clientAddress ? `<div style="font-size:13px;color:#6b7280;line-height:1.8;margin-top:4px">${invoice.clientAddress}</div>` : '',
                (invoice.clientCity || invoice.clientCountry || invoice.clientPostalCode)
                    ? `<div style="font-size:13px;color:#6b7280;line-height:1.8">${[invoice.clientCity, invoice.clientPostalCode, invoice.clientCountry].filter(Boolean).join(', ')}</div>`
                    : '',
            ].filter(Boolean).join('');

            const css = `
                *{box-sizing:border-box;margin:0;padding:0}
                body{font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#182035;background:#f0f4f8}
                .outer{padding:28px 20px 40px;width:794px}
                .card{max-width:750px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,32,53,.10)}
                .top-bar{height:5px;background:linear-gradient(90deg,#41D067 0%,#2DB851 100%)}
                .inv-header{padding:24px 32px;border-bottom:1px solid #f0f2f5;display:flex;justify-content:space-between;align-items:center}
                .inv-meta{text-align:right}
                .inv-title{font-size:26px;font-weight:900;color:#182035;letter-spacing:-0.5px;line-height:1}
                .inv-badge{display:inline-block;background:${status.bg};color:${status.color};font-size:11px;font-weight:700;padding:4px 12px;border-radius:20px;text-transform:uppercase;letter-spacing:.5px;margin-top:8px}
                .two-col{display:flex;gap:0;border-bottom:1px solid #f0f2f5}
                .col-bill{flex:1;padding:22px 32px;border-right:1px solid #f0f2f5}
                .col-details{flex:1;padding:22px 32px}
                .col-label{font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px}
                .meta-row{display:flex;justify-content:space-between;font-size:13px;color:#6b7280;padding:3px 0}
                .meta-row span:last-child{font-weight:600;color:#182035}
                .items-section{padding:22px 32px 0}
                .items-label{font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px}
                table{width:100%;border-collapse:collapse;border:1px solid #e9ecef;overflow:hidden}
                thead th{padding:11px 16px;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;text-align:left;background:#f8fffe;border-bottom:2px solid #d1fae5}
                thead th:last-child{text-align:right}
                .totals{padding:8px 32px;display:flex;justify-content:flex-end;margin-top:0}
                .totals-box{min-width:240px}
                .t-row{display:flex;justify-content:space-between;font-size:13px;color:#6b7280;padding:5px 0}
                .t-row span:last-child{font-weight:600;color:#182035}
                .t-divider{border-top:1px solid #e9ecef;margin:8px 0}
                .t-total{display:flex;justify-content:space-between;align-items:center;padding-top:8px}
                .t-total span:first-child{font-size:15px;font-weight:800;color:#182035}
                .t-total span:last-child{font-size:22px;font-weight:900;color:#41D067}
                .note-box{margin:12px 32px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 18px;font-size:13px;color:#92400e;line-height:1.6}
                .footer{margin-top:22px;border-top:1px solid #e9ecef;padding:18px 32px;display:flex;justify-content:space-between;align-items:flex-end;background:#f8fafc}
                .footer-info{font-size:12px;color:#9ca3af;line-height:1.8}
                .footer-info strong{font-size:14px;font-weight:800;color:#182035;display:block;margin-bottom:2px}
                .thank-you{font-size:13px;font-weight:700;color:#41D067}
            `;

            const bodyHtml = `
                <div class="outer">
                <div class="card">
                  <div class="top-bar"></div>
                  <div class="inv-header">
                    <div>${logoHtml}</div>
                    <div class="inv-meta">
                      <div class="inv-title">INVOICE</div>
                      <div class="inv-badge">${status.label}</div>
                      <div style="font-size:13px;font-weight:700;color:#182035;margin-top:6px">${invoice.invoiceNumber}</div>
                    </div>
                  </div>
                  <div class="two-col">
                    <div class="col-bill"><div class="col-label">Billed To</div>${billToLines}</div>
                    <div class="col-details">
                      <div class="col-label">Invoice Details</div>
                      <div class="meta-row"><span>Invoice No.</span><span>${invoice.invoiceNumber}</span></div>
                      <div class="meta-row"><span>Issue Date</span><span>${issueDate}</span></div>
                      <div class="meta-row"><span>Due Date</span><span style="color:${invoice.status === 'overdue' ? '#dc2626' : '#182035'}">${invoice.dueDate}</span></div>
                      ${invoice.paidDate ? `<div class="meta-row"><span>Paid On</span><span style="color:#16a34a">${invoice.paidDate}</span></div>` : ''}
                    </div>
                  </div>
                  <div class="items-section">
                    <div class="items-label">Items &amp; Services</div>
                    <table><thead><tr><th>Description</th><th style="text-align:right">Amount</th></tr></thead><tbody>${itemsHtml}</tbody></table>
                  </div>
                  <div class="totals"><div class="totals-box">
                    <div class="t-row"><span>Subtotal</span><span>${ac.format(invoice.total)}</span></div>
                    <div class="t-row"><span>Tax (0%)</span><span>${ac.symbol}0.00</span></div>
                    <div class="t-divider"></div>
                    <div class="t-total"><span>Total Due</span><span>${ac.format(invoice.total)}</span></div>
                  </div></div>
                  ${invoice.notes ? `<div class="note-box"><strong>Note:</strong> ${invoice.notes}</div>` : ''}
                  <div class="footer">
                    <div class="footer-info"><strong>${logoText}</strong>${email ? email + '<br>' : ''}${phone ? phone + '<br>' : ''}${address || ''}</div>
                    <div class="thank-you">Thank you for your business!</div>
                  </div>
                </div></div>
            `;

            // Create an off-screen container, inject styles + HTML, capture it
            const container = document.createElement('div');
            container.style.cssText = 'position:fixed;left:-9999px;top:0;width:794px;background:#f0f4f8;z-index:-1';
            const styleEl = document.createElement('style');
            styleEl.textContent = css;
            container.appendChild(styleEl);
            const contentEl = document.createElement('div');
            contentEl.innerHTML = bodyHtml;
            container.appendChild(contentEl);
            document.body.appendChild(container);

            // Wait for fonts/images to settle
            await new Promise(r => setTimeout(r, 300));

            const canvas = await html2canvas(container, {
                scale: 2,
                useCORS: true,
                backgroundColor: '#f0f4f8',
                logging: false,
            });

            document.body.removeChild(container);

            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
            const pageW = pdf.internal.pageSize.getWidth();
            const pageH = pdf.internal.pageSize.getHeight();
            const imgH = (canvas.height * pageW) / canvas.width;

            // Multi-page support for tall invoices
            let yOffset = 0;
            let remaining = imgH;
            while (remaining > 0) {
                pdf.addImage(imgData, 'PNG', 0, -yOffset, pageW, imgH);
                remaining -= pageH;
                yOffset += pageH;
                if (remaining > 0) pdf.addPage();
            }

            pdf.save(`${invoice.invoiceNumber}.pdf`);
        } catch (err) {
            console.error('PDF generation failed', err);
            // Fallback: open print dialog
            const win = window.open('', '_blank');
            if (win) { win.document.write('<p>Download failed. Please try again.</p>'); win.document.close(); }
        } finally {
            setDownloading(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>

                <div style={{ height: '5px', background: 'linear-gradient(90deg, #41D067 0%, #2DB851 100%)', borderRadius: '16px 16px 0 0' }}></div>

                <div className="px-8 py-5 flex items-center justify-between border-b border-gray-100">
                    <div className="flex items-center gap-3">
                        {logoUrl ? (
                            <img src={logoUrl} alt={logoText} className="h-10 w-auto object-contain" />
                        ) : (
                            <>
                                <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center font-extrabold text-white text-xl flex-shrink-0">
                                    {logoText[0]}
                                </div>
                                <span className="text-secondary font-extrabold text-xl tracking-tight">{logoText}</span>
                            </>
                        )}
                    </div>
                    <div className="text-right">
                        <p className="text-[10px] font-bold uppercase tracking-widest text-gray-400 mb-1">Invoice</p>
                        <p className="text-2xl font-extrabold text-secondary">{invoice.invoiceNumber}</p>
                        <span className={`inline-flex items-center text-[10px] font-bold px-2.5 py-1 rounded-full mt-1 ${status.cls}`}>
                            {status.label}
                        </span>
                    </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-gray-100 border-b border-gray-100">
                    <div className="p-6">
                        <p className="text-[10px] font-bold text-primary uppercase tracking-widest mb-3">Billed To</p>
                        <p className="font-bold text-secondary text-base">{invoice.clientName}</p>
                        {(invoice.clientAddress || invoice.clientCity || invoice.clientCountry || invoice.clientPostalCode) && (
                            <p className="text-xs text-gray-500 leading-relaxed mt-1">
                                {invoice.clientAddress && <>{invoice.clientAddress}<br /></>}
                                {[invoice.clientCity, invoice.clientPostalCode].filter(Boolean).join(', ')}
                                {(invoice.clientCity || invoice.clientPostalCode) && invoice.clientCountry ? ', ' : ''}
                                {invoice.clientCountry}
                            </p>
                        )}
                    </div>
                    <div className="p-6 space-y-2.5 text-sm">
                        <p className="text-[10px] font-bold text-primary uppercase tracking-widest mb-3">Invoice Details</p>
                        <div className="flex justify-between">
                            <span className="text-gray-400">Invoice No.</span>
                            <span className="font-bold text-secondary">{invoice.invoiceNumber}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-gray-400">Issue Date</span>
                            <span className="font-semibold text-secondary">{issueDate}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-gray-400">Due Date</span>
                            <span className={`font-semibold ${invoice.status === 'overdue' ? 'text-red-600' : 'text-secondary'}`}>{invoice.dueDate}</span>
                        </div>
                        {invoice.paidDate && (
                            <div className="flex justify-between">
                                <span className="text-gray-400">Paid On</span>
                                <span className="font-semibold text-green-600">{invoice.paidDate}</span>
                            </div>
                        )}
                    </div>
                </div>

                <div className="px-8 pt-6">
                    <p className="text-[10px] font-bold text-primary uppercase tracking-widest mb-3">Items &amp; Services</p>
                    <div className="rounded-xl overflow-hidden border border-gray-200">
                        <table className="w-full text-sm">
                            <thead>
                                <tr style={{ background: '#f8fffe' }}>
                                    <th className="text-left px-4 py-3 text-gray-500 text-[10px] font-bold uppercase tracking-widest border-b-2 border-green-100">Description</th>
                                    <th className="text-right px-4 py-3 text-gray-500 text-[10px] font-bold uppercase tracking-widest border-b-2 border-green-100">Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {invoice.items.map((item, idx) => (
                                    <tr key={idx} className={idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}>
                                        <td className="px-4 py-3.5 text-gray-700">{item.description}</td>
                                        <td className="px-4 py-3.5 text-right font-semibold text-secondary">{ac.format(item.amount)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>

                <div className="flex justify-end px-8 pt-4 pb-2">
                    <div className="min-w-[220px] space-y-1.5">
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-400">Subtotal</span>
                            <span className="font-semibold text-secondary">{ac.format(invoice.total)}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                            <span className="text-gray-400">Tax (0%)</span>
                            <span className="font-semibold text-secondary">{ac.symbol}0.00</span>
                        </div>
                        <div className="border-t border-gray-200 pt-2.5 flex justify-between items-center">
                            <span className="font-extrabold text-secondary text-sm">Total Due</span>
                            <span className="text-2xl font-extrabold text-primary">{ac.format(invoice.total)}</span>
                        </div>
                    </div>
                </div>

                {invoice.notes && (
                    <div className="mx-8 mb-2 bg-amber-50 border border-amber-200 rounded-xl px-5 py-3.5 text-sm text-amber-800">
                        <i className="fas fa-info-circle mr-2 text-amber-400"></i>
                        <strong>Note:</strong> {invoice.notes}
                    </div>
                )}

                <div className="mx-8 mt-4 mb-0 border-t border-gray-100 pt-4 pb-6 flex items-end justify-between">
                    <div>
                        <p className="font-extrabold text-secondary text-sm mb-0.5">{logoText}</p>
                        <p className="text-xs text-gray-400 leading-relaxed">
                            {email}{phone && <><br />{phone}</>}{address && <><br />{address}</>}
                        </p>
                    </div>
                    <p className="text-sm font-bold text-primary">Thank you for your business!</p>
                </div>

                <div className="px-8 py-4 border-t border-gray-100 bg-gray-50/60 rounded-b-2xl flex items-center gap-3 flex-wrap">
                    <button
                        onClick={handleDownloadPDF}
                        disabled={downloading}
                        className="flex items-center gap-2 bg-secondary hover:bg-secondary/90 text-white font-bold px-5 py-2.5 rounded-xl text-sm transition-all shadow-sm disabled:opacity-70 disabled:cursor-wait">
                        {downloading
                            ? <><i className="fas fa-spinner fa-spin"></i>Generating…</>
                            : <><i className="fas fa-file-pdf"></i>Download PDF</>
                        }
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
