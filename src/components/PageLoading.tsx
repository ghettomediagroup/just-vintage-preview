/**
 * Shown in the page area while a page's code downloads on a first visit (the customizer, saved
 * designs and person pages load on demand). The header and footer stay in place. The message
 * fades in only after a short pause, so a fast connection never sees it flash.
 */
export function PageLoading() {
  return (
    <div className="page-loading container" role="status" data-testid="page-loading">
      <span className="page-loading__text">Loading the page</span>
    </div>
  );
}
