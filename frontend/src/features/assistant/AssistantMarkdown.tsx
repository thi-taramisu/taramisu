import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** Tells whether a link target is a page of this app. */
function staysInApp(href: string | undefined): boolean {
  if (!href) return false
  try {
    return new URL(href, window.location.href).origin === window.location.origin
  } catch {
    return false
  }
}

const components: Components = {
  // Only a link into this app is a link; it opens in a new tab and does not get access to this page. Any other
  // target is shown as text with its address: the assistant reads several projects, and text in one of them can
  // make the model put data of another one into a link, which a click would send to that site.
  a: ({ node: _node, children, href, ...props }) =>
    staysInApp(href) ? (
      <a {...props} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">{children}</a>
    ) : (
      <span>{children}{href && children !== href ? ` (${href})` : null}</span>
    ),
  // Images are not loaded: the browser would request the URL without a click, and text in the project can make
  // the model put project data into that URL. The alt text is shown instead.
  img: ({ alt }) => <>{alt}</>,
  table: ({ node: _node, ...props }) => (
    <div className="overflow-x-auto">
      <table {...props} className="border-collapse text-xs" />
    </div>
  ),
  tbody: ({ node: _node, ...props }) => <tbody {...props} className="striped-rows" />,
}

/**
 * Renders an assistant answer as Markdown (GitHub flavour: lists, tables, code). The text comes from the model,
 * so raw HTML is not rendered and unsafe link targets are dropped (react-markdown defaults), links that leave
 * this app are shown as text, and images are replaced by their alt text.
 */
export function AssistantMarkdown({ children }: { children: string }) {
  return (
    <div className="space-y-2 break-words [&_code]:rounded [&_code]:bg-background/60 [&_code]:px-1 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-background/60 [&_pre]:p-2 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_td]:border [&_td]:px-1.5 [&_td]:py-0.5 [&_th]:border [&_th]:px-1.5 [&_th]:py-0.5 [&_th]:text-left [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  )
}
