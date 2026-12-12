// A number with its source (F8): hover or focus it to see which capture file, and which field
// of it, the value came from. Works without JavaScript (CSS only), so it is fine in server pages.
export default function Src({ s, children, className = '' }: { s: string; children: React.ReactNode; className?: string }) {
  return <span className={'src ' + className} tabIndex={0}>
    {children}<span className="srctip" role="tooltip"><b>Source</b>{s}</span>
  </span>;
}
