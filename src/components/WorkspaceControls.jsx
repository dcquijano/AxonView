import React, { useEffect, useState } from 'react';
import {
  AlertCircle, BookOpen, Check, ChevronDown, Copy, DownloadCloud, Eye, EyeOff, FolderUp,
  Globe, History, KeyRound, LoaderCircle, MessageSquare, Monitor, QrCode,
  RefreshCw, Settings2, ShieldCheck, Wifi, X, Cable, ScreenShare, Star, SlidersHorizontal,
  PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { APP_VERSION } from '../data/downloads';
import { ThemePicker } from './Navbar';
import { ToolModal } from './SessionTools';
import LanPairing from './LanPairing';
import { t } from '../lib/i18n';
import '../workspace.css';

export function IconButton({ label, children, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} className="vd-icon-btn" {...props}>
      {children}
    </button>
  );
}

export function WorkspaceHeader({ native, openTool, transfers, unread, checking, onCheck, setupAvailable, hideUpdates }) {
  return (
    <header className="vd-header">
      <div className="vd-wrap vd-bar">
        {native ? (
          <div className="vd-brand">
            <span className="vd-logo">
              <svg width="25" height="25" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M19.8 11V6A1.8 1.8 0 0 0 18 4.2H4.4A1.8 1.8 0 0 0 2.6 6v9a1.8 1.8 0 0 0 1.8 1.8h7M7.5 20h6M10.5 17v3"
                  stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                <path d="m12.1 9.6 10 4.1-4 1.5 2.8 3.3-2.2 1.9-2.8-3.4-2.1 3.6Z" fill="currentColor" />
              </svg>
            </span>
            <span>Axon<span>View</span></span>
            <small>v{APP_VERSION}</small>
          </div>
        ) : <h1 className="vd-heading"><Monitor /> Remote desktop</h1>}

        <nav className="vd-tools" aria-label="Session tools">
          {[
            ['files', FolderUp, 'File transfer', transfers],
            ['chat', MessageSquare, 'Chat', unread],
            ['history', History, 'History', 0],
          ].map(([tool, Icon, label, count]) => (
            <button key={tool} type="button" onClick={() => openTool(tool)} aria-haspopup="dialog">
              <Icon />{label}{count > 0 && <span className="vd-counter">{count}</span>}
            </button>
          ))}
        </nav>
        <div className="vd-options">
          {setupAvailable && (
            <IconButton label="Open setup guide" aria-haspopup="dialog" onClick={() => openTool('setup')}>
              <BookOpen />
            </IconButton>
          )}
          {!hideUpdates && (
            <IconButton label={checking ? 'Checking for updates' : 'Check for updates'} disabled={checking} onClick={onCheck}>
              {checking ? <LoaderCircle className="animate-spin" /> : <DownloadCloud />}
            </IconButton>
          )}
          {native && <div className="vd-appearance"><ThemePicker /><ChevronDown /></div>}
        </div>
      </div>
    </header>
  );
}

export function UpdateNotice({ update, api, dismiss, installMobile }) {
  const { status, version, latestVersion, downloadUrl, releaseUrl, percent, message, fileName } = update;
  if (status === 'idle') return null;
  const external = downloadUrl || releaseUrl;
  const ext = fileName?.split('.').pop().toUpperCase();
  const text = {
    checking: 'Checking GitHub Releases for updates…',
    available: message || `AxonView v${latestVersion} is available. You have v${version}.`,
    downloading: `Downloading update… ${percent || 0}%`,
    downloaded: 'Update ready. Restart AxonView to install it.',
  }[status] || message;
  return (
    <div className="vd-notice" role={status === 'error' ? 'alert' : 'status'}>
      {status === 'error' ? <AlertCircle /> : <DownloadCloud />}
      <span>{text}</span>
      {status === 'available' && (update.apk ? (
        <button type="button" onClick={installMobile}>{update.ready ? 'Install update' : 'Update now'}</button>
      ) : update.altStore ? (
        <>
          <a href={update.altStore}>Update in AltStore Classic</a>
          <a href="https://faq.altstore.io/" target="_blank" rel="noreferrer">Setup help</a>
        </>
      ) : external ? (
        <a href={external} target="_blank" rel="noreferrer">
          {downloadUrl && ext ? `Download ${ext}` : 'View release'}
        </a>
      ) : <button type="button" onClick={() => api.downloadUpdate()}>Download update</button>)}
      {status === 'downloaded' && <button type="button" onClick={() => api.installUpdate()}>Restart &amp; install</button>}
      {status !== 'preparing' && <IconButton label="Dismiss update" onClick={dismiss}><X /></IconButton>}
    </div>
  );
}

function CopyButton({ value, label }) {
  const [result, setResult] = useState('');
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(''), 1800);
    return () => clearTimeout(timer);
  }, [result]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(String(value));
      setResult('Copied');
    } catch {
      setResult('Copy failed');
    }
  }
  return (
    <span className="vd-copy">
      <IconButton label={`Copy ${label}`} disabled={!value} onClick={copy}>
        {result === 'Copied' ? <Check /> : <Copy />}
      </IconButton>
      <span role="status">{result}</span>
    </span>
  );
}

export function DeviceStrip({ info, setInfo, api, deviceId, status, newId, sharing, onShowQr }) {
  const [visible, setVisible] = useState(false);
  const [showNetwork, setShowNetwork] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const lan = info?.serverRunning;
  const online = status === 'online';
  const deviceState = online ? 'Online' : status === 'connecting' ? 'Connecting' : 'Internet offline';
  useEffect(() => {
    if (!info?.pinExpiresAt) return undefined;
    const id = setInterval(() => setNowTick(Date.now()), 15000);
    return () => clearInterval(id);
  }, [info?.pinExpiresAt]);
  const expiryLabel = info?.pinTtl === 'after-session'
    ? 'Rotates after session'
    : info?.pinExpiresAt > nowTick
    ? `Expires in ${Math.max(1, Math.ceil((info.pinExpiresAt - nowTick) / 60000))}m`
    : '';
  useEffect(() => {
    if (!visible) return;
    const hide = () => setVisible(false);
    const timer = setTimeout(hide, 30000);
    window.addEventListener('blur', hide);
    return () => { clearTimeout(timer); window.removeEventListener('blur', hide); };
  }, [visible]);
  useEffect(() => setVisible(false), [info?.pin, sharing]);
  return (
    <>
      <div className="vd-device vd-surface">
        <div className="vd-machine">
          <span className="vd-machine-icon"><Monitor /><i data-status={status} /></span>
          <div className="vd-host">
            <div className="vd-caption">This PC</div>
            <h1 title={info?.hostname}>{info?.hostname || 'Loading…'}</h1>
            <span className="vd-online" data-status={status} role="status">{deviceState}</span>
          </div>
        </div>
        <div className="vd-key">
          <div className="vd-caption"><Globe /> Internet ID</div>
          <div className="vd-value">
            <strong>{deviceId}</strong>
            <CopyButton label="Internet ID" value={deviceId} />
            {onShowQr && (
              <IconButton label="Show pairing QR code" aria-haspopup="dialog" disabled={!deviceId} onClick={onShowQr}>
                <QrCode />
              </IconButton>
            )}
            <IconButton label="Generate new Internet ID" disabled={sharing} onClick={newId}><RefreshCw /></IconButton>
          </div>
        </div>
        <div className="vd-key">
          <div className="vd-caption">
            <KeyRound /> Session PIN
            {info?.totpEnabled && <span className="ml-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">2FA</span>}
          </div>
          <div className="vd-value">
            <strong className={visible ? '' : 'vd-secret'}>{visible ? info?.pin : '••••••'}</strong>
            <IconButton label={visible ? 'Hide session PIN' : 'Show session PIN'} aria-pressed={visible}
              disabled={!info?.pin} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff /> : <Eye />}</IconButton>
            <CopyButton label="session PIN" value={info?.pin} />
            <IconButton label="Generate new PIN" disabled={!info?.pin} onClick={async () => setInfo(await api.regeneratePin())}>
              <RefreshCw />
            </IconButton>
          </div>
          {expiryLabel && <div className="text-[11px] text-slate-500 mt-0.5">{expiryLabel}</div>}
        </div>
        <div className="vd-key vd-network">
          <div className="vd-caption"><Wifi /> LAN address</div>
          <div className="vd-value">
            <strong>{lan ? <>{info.primaryIp}<span>:{info.port}</span></> : info ? 'Offline' : 'Loading…'}</strong>
            {lan && <CopyButton label="LAN IP address" value={info.primaryIp} />}
            <IconButton label="LAN settings and certificate" aria-haspopup="dialog" onClick={() => setShowNetwork(true)}>
              <Settings2 />
            </IconButton>
          </div>
        </div>
      </div>
      {info?.lanError && <div role="alert" className="vd-notice"><AlertCircle />{info.lanError}</div>}
      <ToolModal open={showNetwork} title="LAN settings" icon={ShieldCheck} onClose={() => setShowNetwork(false)}>
        <div className="space-y-3 text-sm text-slate-600">
          <p>{lan ? `Listening on port ${info.port}` : 'LAN server offline'}</p>
          {info?.addresses?.map(({ address, interface: name }) => (
            <div className="flex items-center gap-2 flex-wrap" key={name + address}>
              <span>{name}</span><code>{address}</code><CopyButton label={name + ' address'} value={address} />
            </div>
          ))}
          <LanPairing local api={api} info={info} setInfo={setInfo} />
        </div>
      </ToolModal>
    </>
  );
}

// Collapsible navigation rail for the desktop and tablet apps. Phones keep the
// compact header toolbar instead.
export function WorkspaceSidebar({ collapsed, onToggle, host, transfers = 0, unread = 0, setupAvailable, onNavigate, openTool, onSettings, onSecurity, lang = 'en' }) {
  const items = [
    ['remote', Cable, t(lang, 'remotePc'), () => onNavigate('remote')],
    host && ['share', ScreenShare, t(lang, 'screenSharing'), () => onNavigate('share')],
    ['devices', Star, t(lang, 'savedComputers'), () => onNavigate('devices')],
    ['files', FolderUp, t(lang, 'fileTransfer'), () => openTool('files'), transfers],
    ['chat', MessageSquare, t(lang, 'chat'), () => openTool('chat'), unread],
    ['history', History, t(lang, 'history'), () => openTool('history')],
    host && onSecurity && ['security', ShieldCheck, t(lang, 'security'), onSecurity],
    ['settings', SlidersHorizontal, t(lang, 'settings'), onSettings],
    setupAvailable && ['setup', BookOpen, t(lang, 'setupGuide'), () => openTool('setup')],
  ].filter(Boolean);
  return (
    <nav className="vd-sidebar" data-collapsed={collapsed ? 'true' : 'false'} aria-label="Workspace">
      <ul>
        {items.map(([id, Icon, label, onClick, count]) => (
          <li key={'nav-' + id}>
            <button type="button" onClick={onClick} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined}>
              <Icon />
              <span className="vd-sidebar-label">{label}</span>
              {count > 0 && <span className="vd-counter">{count}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="vd-sidebar-toggle" onClick={onToggle} aria-expanded={!collapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
        {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        <span className="vd-sidebar-label">Collapse</span>
      </button>
    </nav>
  );
}

export function PermissionSwitch({ icon: Icon, label, checked, onChange, disabled, description }) {
  return (
    <button type="button" className="vd-permission" role="switch" aria-checked={checked}
      disabled={disabled} onClick={() => onChange(!checked)}>
      <Icon />
      <span>{label}{description && <small>{description}</small>}</span>
      <span className="vd-switch" aria-hidden="true" />
    </button>
  );
}

export function EmptyDisplay({ connecting, waitingHostName, linkReady, retrying, retryDetail }) {
  const title = !connecting ? 'No active session' : waitingHostName ? 'Waiting for approval'
    : linkReady ? 'Waiting for video' : retrying ? 'Reconnecting…' : 'Connecting…';
  const detail = !connecting ? 'Connect to a PC to see its screen here.'
    : waitingHostName ? `Waiting for ${waitingHostName} to accept your request.`
    : linkReady ? 'You can transfer files while the host starts sharing.'
    : retrying && retryDetail ? `The network changed or dropped. ${retryDetail}`
    : 'Establishing a connection to the remote PC.';
  return (
    <div className="vd-empty" role="status">
      {connecting ? <LoaderCircle className="animate-spin" /> : (
        <svg viewBox="0 0 264 124" fill="none" aria-hidden="true" className="vd-art">
          <defs>
            <linearGradient id="vd-edge" x1="0" y1="0" x2=".65" y2="1">
              <stop stopColor="#CDC4FF" /><stop offset=".42" stopColor="#9684FF" /><stop offset="1" stopColor="#6452D5" />
            </linearGradient>
            <linearGradient id="vd-glass" x1=".2" y1="0" x2=".7" y2="1">
              <stop stopColor="#52469D" /><stop offset="1" stopColor="#1C2249" />
            </linearGradient>
            <linearGradient id="vd-wave" x1=".1" y1="1" x2=".85" y2="0">
              <stop stopColor="#4441B7" /><stop offset=".55" stopColor="#8B72FF" /><stop offset="1" stopColor="#96BBFF" />
            </linearGradient>
            <g id="vd-monitor">
              <path d="M39 60v14l-12 5v2h38v-2l-12-5V60" fill="url(#vd-glass)" stroke="url(#vd-edge)" strokeLinejoin="round" />
              <rect x="3" y="-2" width="92" height="66" rx="6" fill="#403889" stroke="#7873DC" />
              <rect width="92" height="66" rx="6" fill="url(#vd-glass)" stroke="url(#vd-edge)" strokeWidth="1.6" />
              <rect x="5" y="5" width="82" height="51" rx="3" fill="#151B41" />
              <path d="M5 41C35 46 53 8 87 21V53Q87 56 84 56H8Q5 56 5 53Z" fill="#4845BD" />
              <path d="M5 44C42 47 42 17 87 19V53Q87 56 84 56H8Q5 56 5 53Z" fill="url(#vd-wave)" />
              <path d="M5 53C39 59 55 18 87 27V53Q87 56 84 56H8Q5 56 5 53Z" fill="#2C2F8B" />
              <path d="M26 56C58 51 58 33 87 30V53Q87 56 84 56Z" fill="url(#vd-glass)" />
              <circle cx="46" cy="61" r="1.4" fill="#BFB9FF" />
            </g>
          </defs>
          <g opacity=".38" stroke="#6D65DC" strokeDasharray="2 5">
            <path d="M6 87 74 114 120 95M147 93 193 115 261 88" />
            <path d="M64 18 130 4 200 18" />
          </g>
          <use href="#vd-monitor" transform="matrix(.91 .18 0 .94 20 13)" />
          <use href="#vd-monitor" transform="matrix(-.91 .18 0 .94 244 13)" />
          <path d="M91 63H173" stroke="#A197FF" strokeWidth="2" strokeDasharray="3 4" />
          <circle cx="132" cy="63" r="20" fill="#6E57EE" stroke="#ADA3FF" strokeWidth="1.5" />
          <path d="M123 59h17l-4-4m5 12h-17l4 4" stroke="white" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M10 35v8m-4-4h8m234 32v8m-4-4h8m-125-55v6m-3-3h6" stroke="#A49AFF" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )}
      <h3>{title}</h3>
      <p>{detail}</p>
    </div>
  );
}
