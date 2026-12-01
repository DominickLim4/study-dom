// Text written by someone else (generated content is untrusted): shown as text, never as HTML.
// The only markup read is `code`, drawn as a code span; line breaks are kept by the CSS.

export function InlineText({ text }: { text: string }) {
  const parts = text.split(/(`[^`\n]+`)/u)
  return (
    <>
      {parts.map((part, index) =>
        part.length > 2 && part.startsWith('`') && part.endsWith('`') ? (
          <code key={index}>{part.slice(1, -1)}</code>
        ) : (
          part
        ),
      )}
    </>
  )
}
