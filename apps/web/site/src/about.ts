for (const image of document.querySelectorAll<HTMLImageElement>(
  '.examples img',
)) {
  const show = () => {
    if (image.naturalWidth) image.style.opacity = '1';
  };
  image.addEventListener('load', show, { once: true });
  show();
}

if (!document.getElementById('archive')) {
  const fromArchive = history.state?.fromAbout;
  if (fromArchive) {
    window.addEventListener('popstate', () => {
      if (location.pathname !== '/about') location.reload();
    });
    document
      .querySelector('#about-back')
      ?.addEventListener('click', (event) => {
        if (
          !(event instanceof MouseEvent) ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        history.back();
      });
  }
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (fromArchive) history.back();
    else location.replace('/');
  });
}
