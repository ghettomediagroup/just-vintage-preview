/**
 * Labeled form fields for checkout and order lookup. Each field links its hint and error to the
 * control with aria-describedby and marks itself aria-invalid while it has an error.
 */
import type { ChangeEvent, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';

interface FieldFrameProps {
  id: string;
  label: ReactNode;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
  children: ReactNode;
}

export const hintId = (id: string) => `${id}-hint`;
export const errorId = (id: string) => `${id}-error`;

export function describedBy(id: string, hint: unknown, error: unknown): string | undefined {
  const ids = [hint ? hintId(id) : null, error ? errorId(id) : null].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

function FieldFrame({ id, label, optional, hint, error, className = '', children }: FieldFrameProps) {
  return (
    <div className={`field${error ? ' field--error' : ''} ${className}`.trim()}>
      <label className="field__label" htmlFor={id}>
        {label}
        {optional ? <span className="field__optional"> (optional)</span> : null}
      </label>
      {hint ? (
        <p className="field__hint" id={hintId(id)}>
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p className="field__error" id={errorId(id)}>
          <ErrorGlyph />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export function ErrorGlyph() {
  return (
    <svg className="field__error-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
      <circle cx="10" cy="10" r="9" fill="currentColor" />
      <path d="M10 5.2v5.6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="10" cy="14.4" r="1.3" fill="#fff" />
    </svg>
  );
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'value' | 'onChange'> & {
  id: string;
  label: ReactNode;
  value: string;
  onValue: (value: string) => void;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  fieldClassName?: string;
};

export function TextField({ id, label, value, onValue, optional, hint, error, fieldClassName, ...rest }: InputProps) {
  return (
    <FieldFrame id={id} label={label} optional={optional} hint={hint} error={error} className={fieldClassName}>
      <input
        id={id}
        name={id}
        className="field__input"
        value={value}
        onChange={(event: ChangeEvent<HTMLInputElement>) => onValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        required={!optional}
        {...rest}
      />
    </FieldFrame>
  );
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'value' | 'onChange'> & {
  id: string;
  label: ReactNode;
  value: string;
  onValue: (value: string) => void;
  hint?: ReactNode;
  error?: string;
  fieldClassName?: string;
  children: ReactNode;
};

export function SelectField({ id, label, value, onValue, hint, error, fieldClassName, children, ...rest }: SelectProps) {
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error} className={fieldClassName}>
      <select
        id={id}
        name={id}
        className="field__input field__select"
        value={value}
        onChange={(event) => onValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        required
        {...rest}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'value' | 'onChange'> & {
  id: string;
  label: ReactNode;
  value: string;
  onValue: (value: string) => void;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  fieldClassName?: string;
};

export function TextAreaField({ id, label, value, onValue, optional, hint, error, fieldClassName, ...rest }: TextAreaProps) {
  return (
    <FieldFrame id={id} label={label} optional={optional} hint={hint} error={error} className={fieldClassName}>
      <textarea
        id={id}
        name={id}
        className="field__input field__textarea"
        value={value}
        onChange={(event) => onValue(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        {...rest}
      />
    </FieldFrame>
  );
}
