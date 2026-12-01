import type { ReactNode } from 'react';

export const STEP_COUNT = 3;

export interface StepHeaderProps {
  headingId: string;
  number: number;
  title: string;
  intro?: ReactNode;
}

/** Step heading. It takes focus when the shopper moves between steps, so it is focusable by script only. */
export function StepHeader({ headingId, number, title, intro }: StepHeaderProps) {
  return (
    <header className="cz-step__header">
      <h2 id={headingId} className="cz-step__title" tabIndex={-1}>
        <span className="cz-step__kicker">
          {`Step ${number} of ${STEP_COUNT}`}
          <span className="visually-hidden">:</span>
        </span>{' '}
        {title}
      </h2>
      {intro ? <p className="cz-step__intro">{intro}</p> : null}
    </header>
  );
}
