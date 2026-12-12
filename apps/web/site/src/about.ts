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
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') location.replace('/');
  });
}
