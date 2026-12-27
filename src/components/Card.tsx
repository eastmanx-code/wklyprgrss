/**
 * A contained metric: header, rule, figure.
 *
 * Every value here is from the shared scales — 24px padding, a 16px card
 * title over an 11px subtitle with 8px between them, and a 1px divider with
 * 16px either side. The header sits on a 48px floor so the rules line up
 * across a row rather than stepping with the title length.
 *
 * The hint is not decoration: a number with no definition gets read as
 * whatever the viewer assumes, and "failing" in particular needs to say what
 * it counts before anyone acts on it.
 */
export function Card({
  title,
  hint,
  children,
  className = "",
  compact = false,
}: {
  /** Words, or a <T> that picks which words. */
  title: React.ReactNode;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** No hint and no grid of cards to line up with: drop the fixed header
      height, which otherwise leaves an empty band under a bare title. */
  compact?: boolean;
}) {
  return (
    <section className={`panel flex flex-col ${className}`}>
      <header
        className={`flex flex-col justify-start ${compact ? "" : "min-h-12"}`}
      >
        <h2 className="card-title">{title}</h2>
        {hint ? <p className="label mt-2">{hint}</p> : null}
      </header>
      <hr className="border-divider my-4 border-0 border-t" />
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}
