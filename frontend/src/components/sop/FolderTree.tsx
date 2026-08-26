import type { SopFolder } from '../../types'

interface Props {
  folders: SopFolder[]
  selectedId: number | null
  onSelect: (folder: SopFolder) => void
  parentId?: number | null
  depth?: number
  canManage?: boolean
  onRename?: (folder: SopFolder) => void
  onDelete?: (folder: SopFolder) => void
}

// Recursive folder tree — mirrors the parent_id adjacency-list rendering already
// used for the CRM's Contact Chain (see Context/9.SOPinternalnFAQ.md §4).
export default function FolderTree({ folders, selectedId, onSelect, parentId = null, depth = 0, canManage, onRename, onDelete }: Props) {
  const children = folders.filter(f => f.parent_id === parentId).sort((a, b) => a.order_index - b.order_index)
  if (children.length === 0) return null

  return (
    <div className={depth > 0 ? 'pl-3 border-l border-[#222d34] ml-2' : ''}>
      {children.map(f => (
        <div key={f.id}>
          <div
            className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 cursor-pointer text-sm transition-colors ${selectedId === f.id ? 'bg-[#00a884] text-white' : 'text-[#d1d7db] hover:bg-[#202c33]'}`}
            onClick={() => onSelect(f)}
          >
            <span className="truncate flex-1">📁 {f.name}</span>
            {canManage && (
              <span className="hidden group-hover:flex items-center gap-1 shrink-0">
                <button onClick={e => { e.stopPropagation(); onRename?.(f) }} className="text-[10px] opacity-70 hover:opacity-100" title="Rename">✏️</button>
                <button onClick={e => { e.stopPropagation(); onDelete?.(f) }} className="text-[10px] opacity-70 hover:opacity-100" title="Delete">🗑</button>
              </span>
            )}
          </div>
          <FolderTree
            folders={folders} selectedId={selectedId} onSelect={onSelect}
            parentId={f.id} depth={depth + 1}
            canManage={canManage} onRename={onRename} onDelete={onDelete}
          />
        </div>
      ))}
    </div>
  )
}
