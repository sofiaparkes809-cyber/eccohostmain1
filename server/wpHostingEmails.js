export function wpWelcomeEmail({ clientName, domain, wpAdminUrl, adminUser, adminPassword, sftpUser, sftpPassword, serverIp, dbName, dbUser }) {
    return {
        subject: `Your WordPress Site is Live — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#1e40af;padding:32px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:24px">Your WordPress Site is Live!</h1>
    <p style="color:#bfdbfe;margin:8px 0 0">${domain}</p>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">Your managed WordPress hosting has been provisioned and is ready to use. Here are all your details:</p>

    <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px;padding:20px;margin:20px 0">
      <h3 style="margin:0 0 12px;color:#0369a1">WordPress Admin</h3>
      <p style="margin:4px 0;color:#374151"><strong>URL:</strong> <a href="${wpAdminUrl}" style="color:#2563eb">${wpAdminUrl}</a></p>
      <p style="margin:4px 0;color:#374151"><strong>Username:</strong> ${adminUser}</p>
      <p style="margin:4px 0;color:#374151"><strong>Password:</strong> <code style="background:#e0f2fe;padding:2px 6px;border-radius:4px">${adminPassword}</code></p>
    </div>

    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:20px;margin:20px 0">
      <h3 style="margin:0 0 12px;color:#15803d">SFTP Access</h3>
      <p style="margin:4px 0;color:#374151"><strong>Host:</strong> ${serverIp}</p>
      <p style="margin:4px 0;color:#374151"><strong>Port:</strong> 22</p>
      <p style="margin:4px 0;color:#374151"><strong>Username:</strong> ${sftpUser}</p>
      <p style="margin:4px 0;color:#374151"><strong>Password:</strong> <code style="background:#dcfce7;padding:2px 6px;border-radius:4px">${sftpPassword}</code></p>
    </div>

    <div style="background:#fefce8;border:1px solid #fde68a;border-radius:8px;padding:20px;margin:20px 0">
      <h3 style="margin:0 0 12px;color:#a16207">Database</h3>
      <p style="margin:4px 0;color:#374151"><strong>Host:</strong> 127.0.0.1</p>
      <p style="margin:4px 0;color:#374151"><strong>Database:</strong> ${dbName}</p>
      <p style="margin:4px 0;color:#374151"><strong>Username:</strong> ${dbUser}</p>
    </div>

    <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;padding:20px;margin:20px 0">
      <h3 style="margin:0 0 8px;color:#c2410c">DNS Setup Required</h3>
      <p style="margin:4px 0;color:#374151">Please point your domain's A record to your server IP to complete setup.</p>
      <p style="margin:4px 0;color:#374151"><strong>A record:</strong> ${domain} → ${serverIp}</p>
      <p style="margin:4px 0;color:#374151"><strong>A record:</strong> www.${domain} → ${serverIp}</p>
      <p style="margin:8px 0 0;color:#6b7280;font-size:13px">SSL will issue automatically once DNS propagates (may take up to 24 hours).</p>
    </div>

    <p style="color:#374151">You can manage your site from your <a href="https://eccohost.com/client-area" style="color:#2563eb">client area</a>.</p>
    <p style="color:#6b7280;font-size:13px">Please save these credentials in a secure location. For security, change your WordPress admin password after first login.</p>
  </div>
  <div style="background:#f9fafb;padding:20px;text-align:center;border-top:1px solid #e5e7eb">
    <p style="color:#9ca3af;font-size:12px;margin:0">Eccohost — Managed WordPress Hosting</p>
  </div>
</div>`,
    };
}

export function wpSuspensionEmail({ clientName, domain, reason, invoiceUrl }) {
    return {
        subject: `Action Required — ${domain} Has Been Suspended`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#dc2626;padding:32px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:24px">Site Suspended</h1>
    <p style="color:#fecaca;margin:8px 0 0">${domain}</p>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">Your WordPress site <strong>${domain}</strong> has been suspended.</p>
    <p style="color:#374151"><strong>Reason:</strong> ${reason || 'Non-payment or service expiry'}</p>
    <p style="color:#374151">To restore your site, please settle any outstanding invoices:</p>
    ${invoiceUrl ? `<div style="text-align:center;margin:24px 0"><a href="${invoiceUrl}" style="background:#dc2626;color:#fff;padding:12px 32px;border-radius:6px;text-decoration:none;font-weight:bold">Pay Now</a></div>` : ''}
    <p style="color:#6b7280;font-size:13px">Your files and database are safe and will be restored immediately upon payment. If you believe this is an error, please contact support.</p>
  </div>
</div>`,
    };
}

export function wpUnsuspensionEmail({ clientName, domain }) {
    return {
        subject: `Your Site is Back Online — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#16a34a;padding:32px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:24px">Site Reactivated</h1>
    <p style="color:#bbf7d0;margin:8px 0 0">${domain}</p>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">Great news! Your WordPress site <strong>${domain}</strong> has been reactivated and is now live.</p>
    <p style="color:#374151">You can access your <a href="https://${domain}/wp-admin" style="color:#2563eb">WordPress admin</a> and your <a href="https://eccohost.com/client-area" style="color:#2563eb">client area</a> as normal.</p>
  </div>
</div>`,
    };
}

export function wpBackupSuccessEmail({ clientName, domain, backupSize, backupDate }) {
    return {
        subject: `Backup Completed — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#1e40af;padding:24px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:20px">Backup Completed</h1>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">Your daily backup for <strong>${domain}</strong> completed successfully.</p>
    <p style="color:#374151"><strong>Date:</strong> ${backupDate}</p>
    ${backupSize ? `<p style="color:#374151"><strong>Size:</strong> ${backupSize}</p>` : ''}
    <p style="color:#374151">You can download or restore this backup from your <a href="https://eccohost.com/client-area" style="color:#2563eb">client area</a>.</p>
  </div>
</div>`,
    };
}

export function wpBackupFailedEmail({ clientName, domain, error }) {
    return {
        subject: `Backup Failed — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#d97706;padding:24px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:20px">Backup Failed</h1>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">The daily backup for <strong>${domain}</strong> failed.</p>
    ${error ? `<p style="color:#374151"><strong>Error:</strong> ${error}</p>` : ''}
    <p style="color:#374151">Our team has been notified. You can also trigger a manual backup from your <a href="https://eccohost.com/client-area" style="color:#2563eb">client area</a>.</p>
  </div>
</div>`,
    };
}

export function wpSslExpiryEmail({ clientName, domain, expiresAt }) {
    return {
        subject: `SSL Certificate Expiring Soon — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#7c3aed;padding:24px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:20px">SSL Expiry Notice</h1>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">The SSL certificate for <strong>${domain}</strong> expires on <strong>${expiresAt}</strong>.</p>
    <p style="color:#374151">Your certificate is set to auto-renew, so no action is needed. This is just a notification.</p>
    <p style="color:#374151">If your site shows an SSL error after the expiry date, please <a href="https://eccohost.com/client-area" style="color:#2563eb">contact support</a>.</p>
  </div>
</div>`,
    };
}

export function wpUpdateAvailableEmail({ clientName, domain, wpVersion, updates }) {
    return {
        subject: `WordPress Update Available — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
  <div style="background:#0891b2;padding:24px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:20px">Update Available</h1>
  </div>
  <div style="padding:32px">
    <p style="color:#374151">Hi ${clientName},</p>
    <p style="color:#374151">Updates are available for your WordPress site <strong>${domain}</strong>.</p>
    ${wpVersion ? `<p style="color:#374151"><strong>WordPress:</strong> Update to ${wpVersion} available</p>` : ''}
    ${updates && updates.length ? `<p style="color:#374151"><strong>Plugins with updates:</strong> ${updates.join(', ')}</p>` : ''}
    <p style="color:#374151">Update from your <a href="https://eccohost.com/client-area" style="color:#2563eb">client area</a>.</p>
  </div>
</div>`,
    };
}

export function wpSiteProvisionedAdminEmail({ domain, clientName, clientEmail, packageName, serverIp }) {
    return {
        subject: `[Admin] New WP Site Provisioned — ${domain}`,
        html: `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
  <h2 style="color:#1e40af">New WordPress Site Provisioned</h2>
  <p><strong>Domain:</strong> ${domain}</p>
  <p><strong>Client:</strong> ${clientName} (${clientEmail})</p>
  <p><strong>Package:</strong> ${packageName}</p>
  <p><strong>Server:</strong> ${serverIp}</p>
</div>`,
    };
}

export function malwareAlertAdminEmail({ domain, count, files, siteId }) {
    const fileRows = (files || []).slice(0, 20).map(f =>
        `<tr><td style="padding:6px 10px;border-bottom:1px solid #fee2e2;font-family:monospace;font-size:12px;color:#374151">${f.path}</td>
         <td style="padding:6px 10px;border-bottom:1px solid #fee2e2;font-size:12px;color:#dc2626;font-weight:bold">${f.threat}</td></tr>`
    ).join('');
    const moreNote = (files || []).length > 20 ? `<p style="color:#6b7280;font-size:12px">...and ${files.length - 20} more files</p>` : '';

    return `
<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#fff;border:1px solid #fecaca;border-radius:8px;overflow:hidden">
  <div style="background:#dc2626;padding:24px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:22px">&#9888; Malware Detected</h1>
    <p style="color:#fecaca;margin:6px 0 0;font-size:14px">${domain}</p>
  </div>
  <div style="padding:28px">
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:16px;margin-bottom:20px">
      <p style="margin:0;color:#991b1b;font-weight:bold;font-size:16px">${count} infected file${count !== 1 ? 's' : ''} found</p>
      <p style="margin:6px 0 0;color:#7f1d1d;font-size:13px">Immediate action is recommended. Consider quarantining this site until the files are cleaned.</p>
    </div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
      <thead>
        <tr>
          <th style="text-align:left;padding:8px 10px;background:#fef2f2;color:#7f1d1d;font-size:12px;text-transform:uppercase">File</th>
          <th style="text-align:left;padding:8px 10px;background:#fef2f2;color:#7f1d1d;font-size:12px;text-transform:uppercase">Threat</th>
        </tr>
      </thead>
      <tbody>${fileRows}</tbody>
    </table>
    ${moreNote}
    <div style="text-align:center;margin-top:24px">
      <a href="${process.env.APP_URL || 'https://eccohost.com'}/admin" style="background:#dc2626;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:14px">Review in Admin Panel</a>
    </div>
  </div>
</div>`;
}
