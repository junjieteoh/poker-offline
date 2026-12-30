export const roomFromPath = () => location.pathname.match(/^\/room\/([A-Z0-9]{6})\/?$/)?.[1] ?? null

export const navigate = (path: string) => {
  history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}
