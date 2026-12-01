/**
 * Preview lab (development only): every garment color, quote-length extremes,
 * slogan and empty states, all three views, and several shirt widths, each with
 * a reference number and an automatic geometry audit.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Person, PortraitAsset, PreviewView, ResolvedDesign } from '../../types/catalog';
import { getFounders, people, quotes } from '../../data/catalog';
import { PreviewPanel } from '../PreviewPanel';
import { ShirtPreview } from '../ShirtPreview';
import { resolveDesign } from '../../lib/resolveDesign';
import { auditShirt, type AuditResult } from './audit';
import {
  PORTRAIT_LENGTHS,
  TEXT_140,
  TEXT_3_WORDS,
  TEXT_STRESS,
  allGarments,
  design,
  garment,
  ids,
  withGarment,
  withPortrait,
  withTestText,
  withoutPortrait,
} from './fixtures';
import './lab.css';

let counter = 0;
const nextRef = () => `L-${String((counter += 1)).padStart(2, '0')}`;

interface CardProps {
  title: string;
  width: number;
  design: ResolvedDesign | null;
  view?: PreviewView;
  variant?: 'full' | 'thumb';
  placeholderText?: string;
  refId: string;
}

function Card({ title, width, design: d, view = 'front', variant = 'full', placeholderText, refId }: CardProps) {
  const host = useRef<HTMLDivElement>(null);
  const [audit, setAudit] = useState<AuditResult | null>(null);

  useLayoutEffect(() => {
    let frame = 0;
    const run = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!host.current) return;
        const result = auditShirt(host.current);
        host.current.dataset.audit = result.ok ? 'ok' : 'fail';
        host.current.dataset.problems = result.problems.join('; ');
        setAudit(result);
      });
    };
    run();
    document.fonts?.ready.then(run).catch(() => undefined);
    const ro = new ResizeObserver(run);
    if (host.current) ro.observe(host.current);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [d, view, variant, width]);

  return (
    <figure className="lab-card" style={{ width }} data-ref={refId}>
      <figcaption className="lab-card__head">
        <strong>{refId}</strong> {title}
        <span className="lab-card__meta">{width}px</span>
      </figcaption>
      <div ref={host} className="lab-card__host" data-lab-shirt={refId}>
        <ShirtPreview design={d} view={view} variant={variant} placeholderText={placeholderText} />
      </div>
      {audit && view === 'front' && (
        <p className={`lab-card__audit ${audit.ok ? 'is-ok' : 'is-bad'}`}>
          {audit.ok ? 'OK' : audit.problems.join(', ')} · fit {audit.fit.toFixed(2)} · {audit.quoteLines} line
          {audit.quoteLines === 1 ? '' : 's'} · {audit.quotePx.toFixed(1)}px
        </p>
      )}
    </figure>
  );
}

function Section({ id, title, children, note }: { id: string; title: string; children: ReactNode; note?: string }) {
  return (
    <section className="lab-section" id={id} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{title}</h2>
      {note && <p className="lab-note">{note}</p>}
      <div className="lab-grid">{children}</div>
    </section>
  );
}

function PanelDemo({ d, width, label }: { d: ResolvedDesign | null; width: number; label: string }) {
  const [view, setView] = useState<PreviewView>('front');
  return (
    <div className="lab-panel" style={{ width }}>
      <p className="lab-card__head">
        <strong>{label}</strong> PreviewPanel · {width}px
      </p>
      <PreviewPanel design={d} view={view} onViewChange={setView} headingLevel={3} placeholderText="Choose a quote" />
    </div>
  );
}

function probe(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth > 0);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

/**
 * Real portrait masks from the portrait pipeline: catalog portraits first, then
 * any mask files already in public/portraits that the catalog does not list yet.
 */
function useRealPortraits(): Array<{ person: Person; portrait: PortraitAsset }> {
  const [found, setFound] = useState<Array<{ person: Person; portrait: PortraitAsset }>>([]);
  useEffect(() => {
    let alive = true;
    Promise.all(
      people.map(async (person) => {
        if (person.portrait) return { person, portrait: person.portrait };
        const light = `/portraits/${person.id}-light.webp`;
        if (!(await probe(light))) return null;
        const portrait: PortraitAsset = {
          light,
          dark: `/portraits/${person.id}-dark.webp`,
          alt: `Halftone portrait of ${person.displayName}`,
          credit: 'Portrait pipeline output (not yet in the catalog)',
          sourceUrl: 'about:blank',
          license: 'See research/portraits',
        };
        return { person, portrait };
      }),
    ).then((list) => {
      if (alive) setFound(list.filter((x): x is { person: Person; portrait: PortraitAsset } => x !== null));
    });
    return () => {
      alive = false;
    };
  }, []);
  return found;
}

function RealPortraits() {
  const found = useRealPortraits();
  if (found.length === 0) return <p className="lab-note">No real portrait masks found yet in public/portraits.</p>;
  return (
    <>
      {found.slice(0, 12).flatMap(({ person, portrait }) => {
        const base = withPortrait(design({ personId: person.id, quoteId: person.featuredQuoteId }), portrait);
        const other = withGarment(base, garment(base.inkMode === 'light-on-dark' ? 'sand' : 'washed-black'));
        return [
          <Card key={`${person.id}-a`} refId={`R-${person.id}`} title={`${person.displayName} · ${base.garment.name}`} width={340} design={base} placeholderText="Choose a quote" />,
          <Card key={`${person.id}-b`} refId={`R-${person.id}-2`} title={`${person.displayName} · ${other.garment.name}`} width={340} design={other} placeholderText="Choose a quote" />,
        ];
      })}
    </>
  );
}

/**
 * Every quote in the catalog at the smallest supported shirt width, with and
 * without a portrait, so a newly researched quote that would not fit shows up as
 * a failed audit. Uses the thumbnail variant (same print layout, no texture) to
 * keep a large catalog fast.
 */
function CatalogSweep({ width }: { width: number }) {
  const designs = quotes.flatMap((q) => {
    const personId = q.type === 'organization-slogan' ? getFounders(q.organizationId!)[0]?.id : q.personId;
    const d = personId ? resolveDesign({ personId, quoteId: q.id }) : null;
    return d?.quote ? [{ id: q.id, d }] : [];
  });
  return (
    <>
      {designs.flatMap(({ id, d }) => [
        <Card
          key={`${id}-p`}
          refId={`C-${id}`}
          title={`${d.quote!.text.length} chars · ${d.person.portrait ? 'portrait' : 'stand-in portrait'}`}
          width={width}
          variant="thumb"
          design={withPortrait(d)}
        />,
        <Card key={`${id}-t`} refId={`C-${id}-t`} title={`${d.quote!.text.length} chars · type only`} width={width} variant="thumb" design={withoutPortrait(d)} />,
      ])}
    </>
  );
}

export function LabApp() {
  counter = 0;
  const params = new URLSearchParams(window.location.search);
  const only = params.get('section');

  const omega = design(ids.omega);
  const omegaJust = design(ids.omegaJust);
  const omegaJustShort = design(ids.omegaJustShort);
  const slogan = design(ids.slogan);
  const douglass = design(ids.douglass);
  const mamie = design(ids.mamie);
  const nikki = design(ids.nikki);
  const baldwinNoQuote = design(ids.baldwinNoQuote);

  // Real people with their own portraits and documented quotes, then the labeled test sentences.
  const lengthCases: Array<[string, ResolvedDesign]> = [
    ...PORTRAIT_LENGTHS.map((selection): [string, ResolvedDesign] => {
      const d = design(selection);
      return [`${d.person.displayName}, ${d.quote?.text.length ?? 0} chars`, d];
    }),
    ['3-word test', withTestText(douglass, TEXT_3_WORDS)],
    ['140-char test', withTestText(omegaJust, TEXT_140)],
    ['Stress, 242 chars', withTestText(douglass, TEXT_STRESS)],
  ];

  const show = (key: string) => !only || only === key;

  return (
    <main className="lab">
      <header className="lab-header">
        <h1>Shirt preview lab</h1>
        <p>
          Development only. Reference numbers (L-01 and up) identify each card. Audits check that the type stays inside
          the print area and clear of the portrait. Portraits are the catalog masks; a card marked stand-in borrows one
          for a layout test, and test sentences carry a fixture name.
        </p>
        <nav className="lab-nav" aria-label="Lab sections">
          {['colors', 'lengths', 'states', 'views', 'widths', 'thumbs', 'panel', 'real', 'catalog'].map((s) => (
            <a key={s} href={`?section=${s}`}>
              {s}
            </a>
          ))}
          <a href="?">all</a>
        </nav>
      </header>

      {show('colors') && (
        <Section id="colors" title="Every garment color, real portrait">
          {allGarments.map((g) => {
            const d = withGarment(g.collections.includes('black-history') ? douglass : omegaJustShort, g);
            return (
              <Card key={g.id} refId={nextRef()} title={`${g.name} · ${d.ink.name} · portrait ${d.portraitInk.name}`} width={300} design={d} />
            );
          })}
        </Section>
      )}

      {show('lengths') && (
        <Section id="lengths" title="Quote lengths, with and without portrait (360px)">
          {lengthCases.map(([label, d]) => (
            <Card key={`p-${label}`} refId={nextRef()} title={`${label} · portrait`} width={360} design={withPortrait(d)} />
          ))}
          {lengthCases.map(([label, d]) => (
            <Card key={`t-${label}`} refId={nextRef()} title={`${label} · type only`} width={360} design={withoutPortrait(d)} />
          ))}
        </Section>
      )}

      {show('states') && (
        <Section id="states" title="Slogan, no quote yet, null design">
          <Card refId={nextRef()} title="Slogan · type only" width={360} design={withoutPortrait(slogan)} />
          <Card
            refId={nextRef()}
            title={`Slogan · ${slogan.person.portrait ? 'portrait' : 'stand-in portrait'}`}
            width={360}
            design={withPortrait(slogan)}
          />
          <Card refId={nextRef()} title="No quote yet" width={360} design={withoutPortrait(baldwinNoQuote)} placeholderText="Choose a quote" />
          <Card
            refId={nextRef()}
            title="No quote yet · portrait"
            width={360}
            design={design({ personId: 'frederick-douglass' })}
            placeholderText="Choose a quote"
          />
          <Card refId={nextRef()} title="Null design" width={360} design={null} />
        </Section>
      )}

      {show('views') && (
        <Section id="views" title="All three views">
          <Card refId={nextRef()} title="Omega · front" width={420} design={omegaJust} />
          <Card refId={nextRef()} title="Omega · sleeves" width={420} design={omega} view="sleeves" />
          <Card refId={nextRef()} title="Omega · inside collar XL" width={420} design={omega} view="collar" />
          <Card refId={nextRef()} title="Black History · sleeves" width={420} design={mamie} view="sleeves" />
          <Card refId={nextRef()} title="Sand · inside collar S" width={420} design={mamie} view="collar" />
          <Card refId={nextRef()} title="Collar, no size yet" width={420} design={baldwinNoQuote} view="collar" />
          <Card refId={nextRef()} title="Slogan · sleeves" width={420} design={slogan} view="sleeves" />
          <Card refId={nextRef()} title="Bone · sleeves" width={420} design={design({ personId: 'arizona-cleaver-stemons', garmentId: 'bone' })} view="sleeves" />
          <Card refId={nextRef()} title="Salmon · collar" width={420} design={design({ personId: 'ethel-hedgeman-lyle', garmentId: 'salmon-pink', size: '2XL' })} view="collar" />
        </Section>
      )}

      {show('widths') && (
        <Section id="widths" title="Shirt widths 280, 360, 520">
          {[280, 360, 520].map((w) => (
            <Card key={`j-${w}`} refId={nextRef()} title="Ernest Everett Just · portrait" width={w} design={omegaJust} />
          ))}
          {[280, 360, 520].map((w) => (
            <Card key={`l-${w}`} refId={nextRef()} title="140-char test · portrait" width={w} design={withTestText(omegaJust, TEXT_140)} />
          ))}
          {[280, 360, 520].map((w) => (
            <Card key={`s-${w}`} refId={nextRef()} title="Stress test · portrait" width={w} design={withTestText(douglass, TEXT_STRESS)} />
          ))}
          {[240, 280].map((w) => (
            <Card key={`n-${w}`} refId={nextRef()} title="Nikki Giovanni · type only" width={w} design={nikki} />
          ))}
        </Section>
      )}

      {show('thumbs') && (
        <Section id="thumbs" title="Thumbnails (160px, front only, no captions)">
          {allGarments.map((g) => (
            <Card
              key={g.id}
              refId={nextRef()}
              title={g.name}
              width={160}
              variant="thumb"
              design={withGarment(g.collections.includes('black-history') ? mamie : omega, garment(g.id))}
            />
          ))}
          <Card refId={nextRef()} title="Thumb · portrait" width={160} variant="thumb" design={omegaJust} />
          <Card refId={nextRef()} title="Thumb · sleeves requested" width={160} variant="thumb" view="sleeves" design={omega} />
        </Section>
      )}

      {only === 'catalog' && (
        <Section id="catalog" title="Every catalog quote at 280px" note="Opened only on its own (?section=catalog), since the catalog keeps growing.">
          <CatalogSweep width={280} />
        </Section>
      )}

      {show('real') && (
        <Section
          id="real"
          title="Real portrait masks (portrait pipeline output)"
          note="Shown with the person's documented quote when the catalog has one, otherwise in the no-quote state."
        >
          <RealPortraits />
        </Section>
      )}

      {show('panel') && (
        <section className="lab-section" id="panel" aria-labelledby="panel-h">
          <h2 id="panel-h">Preview panel</h2>
          <div className="lab-grid">
            <PanelDemo label={nextRef()} d={omegaJust} width={560} />
            <PanelDemo label={nextRef()} d={mamie} width={560} />
            <PanelDemo label={nextRef()} d={slogan} width={340} />
            <PanelDemo label={nextRef()} d={null} width={340} />
          </div>
        </section>
      )}
    </main>
  );
}
