/**
 * Text whose digits roll into place when they change (the clock). Each character is keyed by its
 * position and value, so only a changed digit remounts and plays its entrance; the look picks the
 * motion (roll, flip, stamp …) in looks.css. Screen readers get the plain text once.
 */
export default function Odometer({ text, className }: { text: string; className?: string }) {
  return (
    <span className={`odo ${className ?? ""}`}>
      <span className="sr">{text}</span>
      {[...text].map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={`${i}:${ch}`} className="dg" aria-hidden="true">
            <i>{ch}</i>
          </span>
        ) : (
          <span key={`${i}:${ch}`} className="sep" aria-hidden="true">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
