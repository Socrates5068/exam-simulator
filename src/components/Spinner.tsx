/** Loading indicator. With `page`, it is centered in the space where the content will appear. */
export function Spinner({ label, page }: { label: string; page?: boolean }) {
  return (
    <span className={`loading ${page ? 'loading-page' : ''}`} role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </span>
  );
}
