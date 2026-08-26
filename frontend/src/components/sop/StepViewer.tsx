import { useMemo } from 'react'
import type { SopStep } from '../../types'
import { linkifyHtml } from '../../lib/linkify'

interface Props {
  steps: SopStep[]
  path?: number[]
}

// Recursive read view: numbered outline (1., 1.1., …), nesting shown via indent + rail.
// description_html comes only from RichTextEditor, authored by manager-role accounts —
// same trust boundary as the rest of this admin-authored CMS content.
export default function StepViewer({ steps, path = [] }: Props) {
  if (steps.length === 0) return null
  return (
    <ol className="space-y-4">
      {steps.map((step, i) => {
        const myPath = [...path, i + 1]
        return (
          <li key={step.id}>
            <div className="flex items-start gap-2">
              <span className="text-[#00a884] font-mono text-xs font-bold mt-0.5 shrink-0">{myPath.join('.')}.</span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-[#e9edef]">{step.title}</h3>
                {step.description_html && <StepDescription html={step.description_html} />}
                {step.children.length > 0 && (
                  <div className="mt-3 pl-4 border-l border-[#222d34] ml-1">
                    <StepViewer steps={step.children} path={myPath} />
                  </div>
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function StepDescription({ html }: { html: string }) {
  // Pasted content (Google Docs/Sheets, WhatsApp, etc.) often carries inline
  // `color: rgb(0,0,0)` styles that render invisible against the dark theme —
  // force every descendant's color to the theme's own, regardless of what's stored.
  // linkifyHtml turns any bare pasted URL (not already an <a>) into a clickable link.
  const linkified = useMemo(() => linkifyHtml(html), [html])
  return (
    <div
      className="mt-1 text-sm text-[#d1d7db] leading-relaxed
        [&_*]:[color:inherit]! [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5
        [&_img]:max-w-full [&_img]:rounded-lg [&_img]:my-2
        [&_video]:max-w-full [&_video]:rounded-lg [&_video]:my-2
        [&_a]:[color:#53bdeb]! [&_a]:underline [&_a]:break-all"
      dangerouslySetInnerHTML={{ __html: linkified }}
    />
  )
}
