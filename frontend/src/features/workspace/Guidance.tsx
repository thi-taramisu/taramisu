import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import excerpts, { images } from 'virtual:guidance'

const components: Components = {
  a: ({ href, children, title }) => <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>,
  table: ({ children }) => <div className="overflow-x-auto"><table className="text-xs">{children}</table></div>,
  img: ({ src, alt, title }) => <img title={title} src={typeof src === 'string' ? images[src] ?? src : src} alt={alt} />,
}

export function Guidance({ topic, field, children }: { topic?: string; field?: string; children: ReactNode }) {
  const { t, i18n } = useTranslation()
  if (!topic) return children
  const key = field ? topic + '.' + field : topic
  const german = i18n.resolvedLanguage === 'de'
  const translated = german && (excerpts.de[key] ?? excerpts.de[topic])
  const content = translated || excerpts.en[key] || excerpts.en[topic]
  if (!content) return children

  return (
    <>
      {german && !translated && <p className="mb-2 text-xs text-muted-foreground">{t('metaSidebar.englishContent')}</p>}
      <article lang={translated ? 'de' : 'en'}
        className="space-y-3 text-sm leading-relaxed wrap-anywhere [&_a]:text-primary [&_a]:underline [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_td]:border [&_td]:p-1 [&_th]:border [&_th]:p-1">
        <Markdown remarkPlugins={[remarkGfm]} skipHtml components={components}>{content}</Markdown>
      </article>
    </>
  )
}
