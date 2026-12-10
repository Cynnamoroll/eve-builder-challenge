import type { StaticExportFiles } from "./ShowcaseApp";

export function ChartHouse({files,onBack}:{files:StaticExportFiles;onBack:()=>void}) {
  return <div className="chart-room">
<div className="harbor-backdrop" aria-hidden="true"></div>
  <div className="room-frame" aria-hidden="true"></div>

  <div className="chart-house">
    <header className="masthead">
      <nav className="top-nav" aria-label="Return">
        <button type="button" className="back-link" onClick={onBack}>
          <svg width="15" height="12" viewBox="0 0 15 12" fill="none" aria-hidden="true" focusable="false">
            <path d="M14 6H2M2 6L6.5 1.5M2 6L6.5 10.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="square"/>
          </svg>
          <span>Back to the table</span>
        </button>
      </nav>
      <h1 className="room-title">The Chart House</h1>
      <p className="room-intro">Archived print-edition files from seeds 20001–20200 (passed an older gate; all three prior batches failed current 45–55% rechecks). A fresh eve trial on seeds 30401–30600 (driver-prescribed tide_ledger.draw: 1 → 0 and driver-supplied approval, 1,200 matches/arm) passed 8/8 (Smuggler 89.875% → 52.75%); the baseline stays unchanged and no new export was generated.</p>
    </header>

    <div className="desk">
      <section className="folio-assembly" aria-labelledby="folio-heading">
        <div className="folio-cover">
          <div className="folio-head">
            <span className="format-stamp format-stamp--brass">PDF</span>
            <span className="folio-rule" aria-hidden="true"></span>
          </div>

          <div className="folio-body">
            <h2 className="object-title object-title--folio" id="folio-heading">Print-and-play cards</h2>
            <p className="object-copy object-copy--folio">All 18 Harbor Guild cards from the archived print edition, with the revised Tide Ledger (draw 1 → 0). Print two copies of each card to build the three guild decks.</p>
          </div>

          <div className="folio-foot">
            <a className="download-link download-link--folio" href={files.pdfPath} download={files.pdfFilename}>
              <span>Download PDF</span>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
                <path d="M8 2.25V10.75M8 10.75L4.5 7.25M8 10.75L11.5 7.25M2.75 13.25H13.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square"/>
              </svg>
            </a>
          </div>
        </div>

        <div className="proof-sheet" aria-label="Sample card prints">
          <figure className="card-plate">
            <img src="/art/cards/tide_ledger.webp" alt="Tide Ledger card illustration" />
          </figure>
          <figure className="card-plate">
            <img src="/art/cards/bribe_dockmaster.webp" alt="Bribe Dockmaster card illustration" />
          </figure>
        </div>
      </section>

      <section className="ledger" aria-labelledby="ledger-heading">
        <div className="ledger-head">
          <span className="format-stamp format-stamp--ink">CSV</span>
          <span className="ledger-rule" aria-hidden="true"></span>
        </div>

        <div className="ledger-body">
          <h2 className="object-title object-title--ledger" id="ledger-heading">Paired match data</h2>
          <p className="object-copy object-copy--ledger">Compare the original and revised rules across the archived 200-seed split (20001–20200). These are bot matches, not human playtests.</p>
        </div>

        <div className="ledger-foot">
          <a className="download-link download-link--ledger" href={files.csvPath} download={files.csvFilename}>
            <span>Download CSV</span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
              <path d="M8 2.25V10.75M8 10.75L4.5 7.25M8 10.75L11.5 7.25M2.75 13.25H13.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square"/>
            </svg>
          </a>
        </div>
      </section>
    </div>
  </div>
  </div>;
}
