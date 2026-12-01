import { canOpenStep, STEP_ORDER, type StepId, type StepStatus } from '../../lib/useDesignState';

export const STEP_LABELS: Record<StepId, string> = {
  person: 'Person',
  quote: 'Quote',
  customize: 'Customize',
};

export interface StepProgressProps {
  current: StepId;
  status: StepStatus;
  /** Short description of each step's choice, shown under its label. */
  values: Partial<Record<StepId, string>>;
  onGo: (step: StepId) => void;
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Three-step progress. Finished or reachable steps are buttons; later steps stay inert until reachable. */
export function StepProgress({ current, status, values, onGo }: StepProgressProps) {
  return (
    <nav className="cz-progress" aria-label="Design steps">
      <ol className="cz-progress__list">
        {STEP_ORDER.map((id, index) => {
          const isCurrent = id === current;
          const done = status[id];
          const reachable = canOpenStep(id, status);
          const value = values[id];
          const state = isCurrent ? 'current' : done ? 'done' : reachable ? 'open' : 'locked';
          const statusText = isCurrent ? 'current step' : done ? 'done' : reachable ? '' : 'not available yet';
          const body = (
            <>
              <span className="cz-progress__num" aria-hidden="true">
                {done && !isCurrent ? <CheckIcon /> : index + 1}
              </span>
              <span className="cz-progress__text">
                <span className="visually-hidden">{`Step ${index + 1}:`}</span>{' '}
                <span className="cz-progress__label">{STEP_LABELS[id]}</span>
                {value ? (
                  <>
                    <span className="visually-hidden">,</span>{' '}
                    <span className="cz-progress__value">{value}</span>
                  </>
                ) : null}
                {statusText ? <span className="visually-hidden">{`, ${statusText}`}</span> : null}
              </span>
            </>
          );
          return (
            <li key={id} className={`cz-progress__item is-${state}`}>
              {reachable && !isCurrent ? (
                <button type="button" className="cz-progress__step" onClick={() => onGo(id)}>
                  {body}
                </button>
              ) : (
                <span className="cz-progress__step" aria-current={isCurrent ? 'step' : undefined}>
                  {body}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
