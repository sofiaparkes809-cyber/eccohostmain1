import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { auth } from '../../firebaseConfig';

const API = '/api/wp-hosting/client';

async function authFetch(path: string, method = 'GET', body?: any) {
    const user = auth.currentUser;
    if (!user) throw new Error('Not authenticated');
    const token = await user.getIdToken();
    const res = await fetch(`${API}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined,
    });
    return res.json();
}

type FMItem = { name: string; type: 'file' | 'dir'; size: number; mtime: string; path: string };
type ClipOp = { items: FMItem[]; mode: 'copy' | 'cut' } | null;

function ext(name: string) { return name.split('.').pop()?.toLowerCase() || ''; }
function isText(name: string) { return ['php','html','htm','css','js','ts','jsx','tsx','json','xml','txt','md','log','env','htaccess','conf','yaml','yml','sh','sql'].includes(ext(name)); }
function fileIcon(name: string, type: string) {
    if (type === 'dir') return <i className="fas fa-folder text-yellow-400" />;
    const e = ext(name);
    if (['php'].includes(e)) return <i className="fab fa-php text-indigo-500" />;
    if (['html', 'htm'].includes(e)) return <i className="fab fa-html5 text-orange-500" />;
    if (['css'].includes(e)) return <i className="fab fa-css3-alt text-blue-500" />;
    if (['js', 'jsx', 'ts', 'tsx'].includes(e)) return <i className="fab fa-js-square text-yellow-500" />;
    if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(e)) return <i className="fas fa-image text-green-500" />;
    if (['zip', 'tar', 'gz', 'rar'].includes(e)) return <i className="fas fa-file-archive text-orange-400" />;
    if (['sql'].includes(e)) return <i className="fas fa-database text-teal-500" />;
    return <i className="fas fa-file text-gray-400" />;
}
function formatSize(bytes: number) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

interface EditorProps {
    siteId: string;
    item: FMItem;
    content: string;
    onChange: (c: string) => void;
    onSave: () => void;
    onClose: () => void;
    saving: boolean;
}

function CodeEditor({ item, content, onChange, onSave, onClose, saving }: EditorProps) {
    const ta = useRef<HTMLTextAreaElement>(null);
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Tab') {
            e.preventDefault();
            const start = ta.current!.selectionStart;
            const end = ta.current!.selectionEnd;
            const newVal = content.substring(0, start) + '    ' + content.substring(end);
            onChange(newVal);
            setTimeout(() => { ta.current!.selectionStart = ta.current!.selectionEnd = start + 4; }, 0);
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault();
            onSave();
        }
    };

    return (
        <div className="fixed inset-0 bg-gray-900 flex flex-col z-50">
            <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
                <div className="flex items-center gap-3">
                    <span className="text-gray-300 text-sm font-mono">{item.path}</span>
                    <span className="text-xs text-gray-500">{ext(item.name).toUpperCase()}</span>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        onClick={onSave}
                        disabled={saving}
                        className="px-3 py-1.5 bg-primary text-white rounded-lg text-xs font-bold hover:bg-primaryDark disabled:opacity-50"
                    >
                        {saving ? 'Saving...' : 'Save (Ctrl+S)'}
                    </button>
                    <button onClick={onClose} className="px-3 py-1.5 bg-gray-600 text-white rounded-lg text-xs hover:bg-gray-700">Close</button>
                </div>
            </div>
            <div className="flex-1 flex overflow-hidden">
                <div className="bg-gray-900 text-gray-600 text-xs font-mono px-2 pt-3 select-none text-right" style={{ minWidth: '48px', lineHeight: '21px' }}>
                    {content.split('\n').map((_, i) => <div key={i}>{i + 1}</div>)}
                </div>
                <textarea
                    ref={ta}
                    className="flex-1 bg-gray-900 text-gray-100 font-mono text-sm p-3 resize-none focus:outline-none"
                    style={{ lineHeight: '21px', tabSize: 4 }}
                    value={content}
                    onChange={e => onChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                    spellCheck={false}
                />
            </div>
        </div>
    );
}

interface CtxMenu { x: number; y: number; items: FMItem[] }

interface Subdomain { id: string; name: string; fullDomain: string; status: string; hasWordPress?: boolean }
interface Props { siteId: string; domain: string }

const WpFileManager: React.FC<Props> = ({ siteId, domain }) => {
    const [currentPath, setCurrentPath] = useState('/');
    const [browseDomain, setBrowseDomain] = useState<string | null>(null); // null = main site
    const [subdomains, setSubdomains] = useState<Subdomain[]>([]);
    const [items, setItems] = useState<FMItem[]>([]);
    const [loading, setLoading] = useState(false);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [clipboard, setClipboard] = useState<ClipOp>(null);
    const [showHidden, setShowHidden] = useState(false);
    const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
    const [editorFile, setEditorFile] = useState<FMItem | null>(null);
    const [editorContent, setEditorContent] = useState('');
    const [editorSaving, setEditorSaving] = useState(false);
    const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null);
    const [msg, setMsg] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
    const [renaming, setRenaming] = useState<FMItem | null>(null);
    const [renameName, setRenameName] = useState('');
    const [newItemType, setNewItemType] = useState<'file' | 'folder' | null>(null);
    const [newItemName, setNewItemName] = useState('');
    const [permsItem, setPermsItem] = useState<FMItem | null>(null);
    const [permsMode, setPermsMode] = useState('644');
    const [folderTree, setFolderTree] = useState<Record<string, FMItem[]>>({});

    const showMsg = (text: string, type: 'success' | 'error' = 'success') => {
        setMsg({ text, type });
        setTimeout(() => setMsg(null), 3000);
    };

    // Fetch active subdomains so we can show the scope bar
    useEffect(() => {
        authFetch(`/sites/${siteId}/subdomains`).then(r => {
            if (r.success) setSubdomains((r.subdomains || []).filter((s: Subdomain) => s.status === 'active'));
        }).catch(() => {});
    }, [siteId]);

    // Include browseDomain in every file-manager API call
    const fm = useCallback(async (cmd: string, payload: any) => {
        const body = browseDomain ? { ...payload, browseDomain } : payload;
        return authFetch(`/sites/${siteId}/files/${cmd}`, 'POST', body);
    }, [siteId, browseDomain]);

    const loadDir = useCallback(async (path: string) => {
        setLoading(true);
        const r = await fm('list', { path });
        let allItems = r.result?.items || [];
        if (!showHidden) allItems = allItems.filter((i: FMItem) => !i.name.startsWith('.'));
        setItems(allItems.sort((a: FMItem, b: FMItem) => {
            if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
            return a.name.localeCompare(b.name);
        }));
        setCurrentPath(path);
        setSelected(new Set());
        setLoading(false);
    }, [fm, showHidden]);

    const loadTreeDir = useCallback(async (path: string) => {
        const r = await fm('list', { path });
        const dirs = (r.result?.items || []).filter((i: FMItem) => i.type === 'dir');
        setFolderTree(p => ({ ...p, [path]: dirs }));
    }, [fm]);

    // Load root whenever scope (browseDomain) or showHidden changes
    useEffect(() => {
        setCurrentPath('/');
        setFolderTree({});
        setSelected(new Set());
        loadDir('/');
        loadTreeDir('/');
    }, [loadDir, loadTreeDir]);

    // Switch scope: null = main site, string = subdomain fullDomain
    const switchScope = (nextDomain: string | null) => {
        setBrowseDomain(nextDomain);
        // loadDir/loadTreeDir will re-run via the useEffect above once fm changes
    };

    const navigate = (item: FMItem) => {
        if (item.type === 'dir') {
            loadDir(item.path);
            loadTreeDir(item.path);
        } else {
            openFile(item);
        }
    };

    const openFile = async (item: FMItem) => {
        if (!isText(item.name)) { showMsg('This file type cannot be edited in the browser.', 'error'); return; }
        const r = await fm('read', { path: item.path });
        setEditorContent(r.result?.content || '');
        setEditorFile(item);
    };

    const saveFile = async () => {
        if (!editorFile) return;
        setEditorSaving(true);
        const r = await fm('write', { path: editorFile.path, content: editorContent });
        setEditorSaving(false);
        if (r.success) { showMsg('File saved'); } else { showMsg(r.error || 'Save failed', 'error'); }
    };

    const doDelete = async (itemsToDelete: FMItem[]) => {
        if (!confirm(`Delete ${itemsToDelete.length} item(s)? This cannot be undone.`)) return;
        for (const item of itemsToDelete) {
            await fm('delete', { path: item.path });
        }
        showMsg(`${itemsToDelete.length} item(s) deleted`);
        loadDir(currentPath);
    };

    const doRename = async () => {
        if (!renaming || !renameName.trim()) return;
        const r = await fm('rename', { path: renaming.path, newName: renameName.trim() });
        if (r.success) { showMsg('Renamed'); loadDir(currentPath); } else { showMsg(r.error || 'Rename failed', 'error'); }
        setRenaming(null);
    };

    const doNewItem = async () => {
        if (!newItemName.trim() || !newItemType) return;
        const path = currentPath.replace(/\/$/, '') + '/' + newItemName.trim();
        const cmd = newItemType === 'file' ? 'create-file' : 'create-folder';
        const r = await fm(cmd, { path });
        if (r.success) { showMsg(`${newItemType} created`); loadDir(currentPath); } else { showMsg(r.error || 'Create failed', 'error'); }
        setNewItemType(null); setNewItemName('');
    };

    const doPermissions = async () => {
        if (!permsItem) return;
        const r = await fm('permissions', { path: permsItem.path, mode: permsMode });
        if (r.success) { showMsg('Permissions updated'); } else { showMsg(r.error || 'Failed', 'error'); }
        setPermsItem(null);
    };

    const doPaste = async () => {
        if (!clipboard) return;
        const destDir = currentPath;
        for (const item of clipboard.items) {
            const dest = destDir.replace(/\/$/, '') + '/' + item.name;
            if (clipboard.mode === 'copy') {
                await fm('copy', { source: item.path, dest });
            } else {
                await fm('move', { source: item.path, dest });
            }
        }
        setClipboard(null);
        showMsg(`${clipboard.items.length} item(s) ${clipboard.mode === 'copy' ? 'copied' : 'moved'}`);
        loadDir(currentPath);
    };

    const selectedItems = items.filter(i => selected.has(i.path));

    const handleSelect = (item: FMItem, e: React.MouseEvent) => {
        const newSel = new Set(selected);
        if (e.shiftKey) {
            const idx = items.indexOf(item);
            const lastIdx = items.findIndex(i => selected.has(i.path));
            if (lastIdx !== -1) {
                const [lo, hi] = [Math.min(idx, lastIdx), Math.max(idx, lastIdx)];
                items.slice(lo, hi + 1).forEach(i => newSel.add(i.path));
            }
        } else if (e.ctrlKey || e.metaKey) {
            if (newSel.has(item.path)) newSel.delete(item.path); else newSel.add(item.path);
        } else {
            newSel.clear(); newSel.add(item.path);
        }
        setSelected(newSel);
    };

    const handleCtxMenu = (e: React.MouseEvent, item?: FMItem) => {
        e.preventDefault();
        const ctxItems = item ? (selected.has(item.path) ? selectedItems : [item]) : selectedItems;
        if (item && !selected.has(item.path)) { setSelected(new Set([item.path])); }
        setCtxMenu({ x: e.clientX, y: e.clientY, items: ctxItems });
    };

    const breadcrumbs = currentPath.split('/').filter(Boolean);

    const FolderTreeNode = ({ path }: { path: string }) => {
        const children = folderTree[path] || [];
        const [open, setOpen] = useState(path === '/');
        return (
            <div>
                <div
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg cursor-pointer text-sm hover:bg-gray-100 ${currentPath === path ? 'bg-green-50 text-primary font-medium' : 'text-gray-700'}`}
                    onClick={() => { loadDir(path); if (!open) { loadTreeDir(path); setOpen(true); } }}
                >
                    <button onClick={e => { e.stopPropagation(); if (!open) loadTreeDir(path); setOpen(p => !p); }} className="w-4 text-gray-400">
                        {children.length > 0 || !open ? <i className={`fas fa-chevron-${open ? 'down' : 'right'} text-xs`} /> : null}
                    </button>
                    <i className="fas fa-folder text-yellow-400 text-xs" />
                    <span className="truncate">{path === '/' ? (browseDomain ?? domain) : path.split('/').filter(Boolean).pop()}</span>
                </div>
                {open && children.map(c => (
                    <div key={c.path} className="pl-4">
                        <FolderTreeNode path={c.path} />
                    </div>
                ))}
            </div>
        );
    };

    return (
        <div className="flex flex-col h-[calc(100vh-240px)] min-h-[500px]">
            {msg && (
                <div className={`mb-2 px-4 py-2 rounded-xl text-sm ${msg.type === 'error' ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                    {msg.text}
                </div>
            )}

            {/* Scope bar — shown only when there are active subdomains */}
            {subdomains.length > 0 && (
                <div className="flex items-center gap-1 mb-3 overflow-x-auto pb-1">
                    <span className="text-xs text-gray-400 flex-shrink-0 mr-1">Browsing:</span>
                    <button
                        onClick={() => switchScope(null)}
                        className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                            browseDomain === null
                                ? 'bg-primary text-white border-primary'
                                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        }`}
                    >
                        <i className="fas fa-home mr-1" />{domain}
                    </button>
                    {subdomains.map(sub => (
                        <button
                            key={sub.id}
                            onClick={() => switchScope(sub.fullDomain)}
                            className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                                browseDomain === sub.fullDomain
                                    ? 'bg-primary text-white border-primary'
                                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                            }`}
                        >
                            <i className={`fas ${sub.hasWordPress ? 'fa-wordpress' : 'fa-globe'} mr-1`} />
                            {sub.name}<span className="text-gray-400">.{domain}</span>
                        </button>
                    ))}
                </div>
            )}

            <div className="flex gap-1 mb-3 bg-gray-50 rounded-xl p-2 flex-wrap">
                <button onClick={() => { setNewItemType('file'); setNewItemName(''); }} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
                    <i className="fas fa-file-plus text-primary" /> New File
                </button>
                <button onClick={() => { setNewItemType('folder'); setNewItemName(''); }} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
                    <i className="fas fa-folder-plus text-yellow-500" /> New Folder
                </button>
                {clipboard && (
                    <button onClick={doPaste} className="px-3 py-1.5 text-xs font-medium bg-primary text-white rounded-lg hover:bg-primaryDark flex items-center gap-1.5">
                        <i className="fas fa-paste" /> Paste ({clipboard.items.length})
                    </button>
                )}
                {selectedItems.length > 0 && (
                    <>
                        <button onClick={() => setClipboard({ items: selectedItems, mode: 'copy' })} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
                            <i className="fas fa-copy" /> Copy
                        </button>
                        <button onClick={() => setClipboard({ items: selectedItems, mode: 'cut' })} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
                            <i className="fas fa-cut" /> Cut
                        </button>
                        {selectedItems.length === 1 && (
                            <button onClick={() => { setRenaming(selectedItems[0]); setRenameName(selectedItems[0].name); }} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50 flex items-center gap-1.5">
                                <i className="fas fa-i-cursor" /> Rename
                            </button>
                        )}
                        <button onClick={() => doDelete(selectedItems)} className="px-3 py-1.5 text-xs font-medium bg-red-50 border border-red-200 text-red-600 rounded-lg hover:bg-red-100 flex items-center gap-1.5">
                            <i className="fas fa-trash" /> Delete
                        </button>
                    </>
                )}
                <div className="flex-1" />
                <button onClick={() => setShowHidden(p => !p)} className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${showHidden ? 'bg-green-50 border-green-200 text-primary' : 'bg-white border-gray-200 text-gray-600'}`}>
                    <i className="fas fa-eye mr-1" /> {showHidden ? 'Hide Hidden' : 'Show Hidden'}
                </button>
                <button onClick={() => setViewMode(m => m === 'list' ? 'grid' : 'list')} className="px-3 py-1.5 text-xs font-medium bg-white border border-gray-200 rounded-lg hover:bg-gray-50">
                    <i className={`fas ${viewMode === 'list' ? 'fa-th' : 'fa-list'}`} />
                </button>
            </div>

            <div className="flex items-center gap-1 mb-3 text-sm">
                <button onClick={() => loadDir('/')} className="text-primary hover:underline text-xs">/</button>
                {breadcrumbs.map((seg, idx) => {
                    const path = '/' + breadcrumbs.slice(0, idx + 1).join('/');
                    return (
                        <React.Fragment key={path}>
                            <i className="fas fa-chevron-right text-gray-300 text-xs" />
                            <button onClick={() => loadDir(path)} className="text-primary hover:underline text-xs">{seg}</button>
                        </React.Fragment>
                    );
                })}
            </div>

            <div className="flex flex-1 gap-3 overflow-hidden">
                <div className="w-48 flex-shrink-0 bg-white rounded-2xl border border-gray-100 p-2 overflow-y-auto">
                    <FolderTreeNode path="/" />
                </div>

                <div
                    className="flex-1 bg-white rounded-2xl border border-gray-100 overflow-y-auto"
                    onContextMenu={e => e.preventDefault()}
                    onClick={() => { setCtxMenu(null); setSelected(new Set()); }}
                >
                    {loading ? (
                        <div className="flex items-center justify-center h-32 text-gray-400">
                            <i className="fas fa-spinner fa-spin text-2xl" />
                        </div>
                    ) : viewMode === 'list' ? (
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="border-b border-gray-100 sticky top-0 bg-white z-10">
                                    <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500">Name</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500">Size</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500">Modified</th>
                                    <th className="px-4 py-2 text-left text-xs font-semibold text-gray-500">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {currentPath !== '/' && (
                                    <tr className="border-b border-gray-50 hover:bg-gray-50 cursor-pointer" onClick={() => loadDir(currentPath.replace(/\/[^/]+$/, '') || '/')}>
                                        <td className="px-4 py-2" colSpan={4}><i className="fas fa-level-up-alt text-gray-400 mr-2" />..</td>
                                    </tr>
                                )}
                                {items.map(item => (
                                    <tr
                                        key={item.path}
                                        className={`border-b border-gray-50 cursor-pointer select-none ${selected.has(item.path) ? 'bg-green-50' : 'hover:bg-gray-50'}`}
                                        onClick={e => { e.stopPropagation(); handleSelect(item, e); }}
                                        onDoubleClick={() => navigate(item)}
                                        onContextMenu={e => { e.stopPropagation(); handleCtxMenu(e, item); }}
                                    >
                                        <td className="px-4 py-2">
                                            <div className="flex items-center gap-2">
                                                {fileIcon(item.name, item.type)}
                                                <span className="text-gray-700">{item.name}</span>
                                            </div>
                                        </td>
                                        <td className="px-4 py-2 text-gray-400 text-xs">{item.type === 'dir' ? '—' : formatSize(item.size)}</td>
                                        <td className="px-4 py-2 text-gray-400 text-xs">{item.mtime ? new Date(item.mtime).toLocaleString() : '—'}</td>
                                        <td className="px-4 py-2">
                                            <div className="flex gap-1">
                                                {item.type === 'file' && isText(item.name) && (
                                                    <button onClick={e => { e.stopPropagation(); openFile(item); }} className="text-xs px-2 py-1 bg-green-100 text-primary rounded hover:bg-green-200">Edit</button>
                                                )}
                                                {item.type === 'dir' && (
                                                    <button onClick={e => { e.stopPropagation(); navigate(item); }} className="text-xs px-2 py-1 bg-yellow-100 text-yellow-700 rounded hover:bg-yellow-200">Open</button>
                                                )}
                                                <button onClick={e => { e.stopPropagation(); doDelete([item]); }} className="text-xs px-2 py-1 bg-red-100 text-red-500 rounded hover:bg-red-200">Del</button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {items.length === 0 && (
                                    <tr><td colSpan={4} className="text-center py-12 text-gray-400">Empty directory</td></tr>
                                )}
                            </tbody>
                        </table>
                    ) : (
                        <div className="p-4 grid grid-cols-4 md:grid-cols-6 gap-3">
                            {currentPath !== '/' && (
                                <div className="flex flex-col items-center gap-1 p-2 rounded-xl hover:bg-gray-50 cursor-pointer" onClick={() => loadDir(currentPath.replace(/\/[^/]+$/, '') || '/')}>
                                    <i className="fas fa-level-up-alt text-gray-400 text-2xl" />
                                    <span className="text-xs text-gray-400">..</span>
                                </div>
                            )}
                            {items.map(item => (
                                <div
                                    key={item.path}
                                    className={`flex flex-col items-center gap-1 p-2 rounded-xl cursor-pointer select-none ${selected.has(item.path) ? 'bg-green-50 ring-2 ring-primary/30' : 'hover:bg-gray-50'}`}
                                    onClick={e => { e.stopPropagation(); handleSelect(item, e); }}
                                    onDoubleClick={() => navigate(item)}
                                    onContextMenu={e => { e.stopPropagation(); handleCtxMenu(e, item); }}
                                >
                                    <div className="text-3xl">{fileIcon(item.name, item.type)}</div>
                                    <span className="text-xs text-gray-600 text-center truncate w-full">{item.name}</span>
                                    {item.type === 'file' && <span className="text-xs text-gray-400">{formatSize(item.size)}</span>}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {ctxMenu && (
                <div
                    className="fixed z-50 bg-white rounded-xl shadow-2xl border border-gray-200 py-1 min-w-40"
                    style={{ top: ctxMenu.y, left: ctxMenu.x }}
                    onClick={e => e.stopPropagation()}
                >
                    {ctxMenu.items.length === 1 && ctxMenu.items[0].type === 'file' && isText(ctxMenu.items[0].name) && (
                        <button onClick={() => { openFile(ctxMenu.items[0]); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                            <i className="fas fa-pencil text-primary w-4" /> Edit
                        </button>
                    )}
                    {ctxMenu.items.length === 1 && ctxMenu.items[0].type === 'dir' && (
                        <button onClick={() => { navigate(ctxMenu.items[0]); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                            <i className="fas fa-folder-open text-yellow-500 w-4" /> Open
                        </button>
                    )}
                    <button onClick={() => { setClipboard({ items: ctxMenu.items, mode: 'copy' }); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                        <i className="fas fa-copy text-gray-400 w-4" /> Copy
                    </button>
                    <button onClick={() => { setClipboard({ items: ctxMenu.items, mode: 'cut' }); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                        <i className="fas fa-cut text-gray-400 w-4" /> Cut
                    </button>
                    {ctxMenu.items.length === 1 && (
                        <button onClick={() => { setRenaming(ctxMenu.items[0]); setRenameName(ctxMenu.items[0].name); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                            <i className="fas fa-i-cursor text-gray-400 w-4" /> Rename
                        </button>
                    )}
                    {ctxMenu.items.length === 1 && (
                        <button onClick={() => { setPermsItem(ctxMenu.items[0]); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50 flex items-center gap-2">
                            <i className="fas fa-shield-alt text-gray-400 w-4" /> Permissions
                        </button>
                    )}
                    <div className="border-t border-gray-100 my-1" />
                    <button onClick={() => { doDelete(ctxMenu.items); setCtxMenu(null); }} className="w-full text-left px-4 py-2 text-sm hover:bg-red-50 text-red-600 flex items-center gap-2">
                        <i className="fas fa-trash w-4" /> Delete
                    </button>
                </div>
            )}

            {ctxMenu && <div className="fixed inset-0 z-40" onClick={() => setCtxMenu(null)} />}

            {renaming && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                    <div className="bg-white rounded-2xl p-5 w-80 shadow-2xl">
                        <h3 className="font-bold mb-3">Rename</h3>
                        <input
                            autoFocus
                            value={renameName}
                            onChange={e => setRenameName(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') doRename(); if (e.key === 'Escape') setRenaming(null); }}
                            className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        <div className="flex gap-2">
                            <button onClick={() => setRenaming(null)} className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm">Cancel</button>
                            <button onClick={doRename} className="flex-1 px-3 py-2 bg-primary text-white rounded-xl text-sm font-bold">Rename</button>
                        </div>
                    </div>
                </div>
            )}

            {newItemType && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                    <div className="bg-white rounded-2xl p-5 w-80 shadow-2xl">
                        <h3 className="font-bold mb-3">New {newItemType === 'file' ? 'File' : 'Folder'}</h3>
                        <input
                            autoFocus
                            value={newItemName}
                            onChange={e => setNewItemName(e.target.value)}
                            placeholder={newItemType === 'file' ? 'filename.php' : 'folder-name'}
                            onKeyDown={e => { if (e.key === 'Enter') doNewItem(); if (e.key === 'Escape') setNewItemType(null); }}
                            className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        <div className="flex gap-2">
                            <button onClick={() => setNewItemType(null)} className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm">Cancel</button>
                            <button onClick={doNewItem} className="flex-1 px-3 py-2 bg-primary text-white rounded-xl text-sm font-bold">Create</button>
                        </div>
                    </div>
                </div>
            )}

            {permsItem && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
                    <div className="bg-white rounded-2xl p-5 w-80 shadow-2xl">
                        <h3 className="font-bold mb-1">Change Permissions</h3>
                        <p className="text-sm text-gray-500 mb-3">{permsItem.path}</p>
                        <div className="grid grid-cols-3 gap-2 mb-4 text-xs text-center text-gray-500">
                            <div>Owner</div><div>Group</div><div>Others</div>
                        </div>
                        <input
                            value={permsMode}
                            onChange={e => setPermsMode(e.target.value)}
                            placeholder="644"
                            className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm mb-3 font-mono focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        <div className="bg-gray-50 rounded-xl p-3 text-xs text-gray-600 mb-4">
                            Common: 644 (files), 755 (folders), 600 (private)
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => setPermsItem(null)} className="flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm">Cancel</button>
                            <button onClick={doPermissions} className="flex-1 px-3 py-2 bg-primary text-white rounded-xl text-sm font-bold">Apply</button>
                        </div>
                    </div>
                </div>
            )}

            {editorFile && createPortal(
                <CodeEditor
                    siteId={siteId}
                    item={editorFile}
                    content={editorContent}
                    onChange={setEditorContent}
                    onSave={saveFile}
                    onClose={() => setEditorFile(null)}
                    saving={editorSaving}
                />,
                document.body
            )}
        </div>
    );
};

export default WpFileManager;
