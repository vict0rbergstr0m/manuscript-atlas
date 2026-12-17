/** Quiet placeholders shown while a page reads the manuscript. Sizes follow the real pages so little jumps. */
function Frame({ children, className = "wide" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`${className} skeleton`} role="status" aria-busy="true" aria-live="polite">
      <span className="visually-hidden">Loading…</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

const Bar = ({ width = "100%", tall }: { width?: string; tall?: boolean }) => (
  <span className={tall ? "skeleton-bar skeleton-title" : "skeleton-bar"} style={{ width }} />
);

const widths = ["96%", "88%", "92%", "70%"];

/** A heading and a few paragraphs: detail and reading pages. */
export function PageSkeleton() {
  return (
    <Frame>
      <div className="skeleton-heading"><Bar width="12rem" tall /></div>
      <section className="panel skeleton-block">
        {widths.map((width, index) => <Bar key={index} width={width} />)}
      </section>
      <section className="panel skeleton-block">
        {widths.slice().reverse().map((width, index) => <Bar key={index} width={width} />)}
      </section>
    </Frame>
  );
}

/** A heading, the search row and a grid of cards: the reference lists. */
export function ListSkeleton({ dictionary }: { dictionary?: boolean }) {
  return (
    <Frame>
      <div className="skeleton-heading"><Bar width="10rem" tall /></div>
      <section className="panel">
        <div className="skeleton-tools"><Bar width="15rem" /></div>
        <ul className={dictionary ? "skeleton-grid skeleton-dictionary" : "skeleton-grid"}>
          {Array.from({ length: dictionary ? 9 : 8 }, (_, index) => (
            <li key={index}><Bar width="55%" /><Bar /><Bar width="75%" /></li>
          ))}
        </ul>
      </section>
    </Frame>
  );
}

/** A block as large as the map's workspace. */
export function MapSkeleton() {
  return (
    <Frame className="map-page">
      <div className="skeleton-map" aria-hidden="true" />
    </Frame>
  );
}
