// Google Analytics for the hosted site: counts visits to musepiano.ca, and does nothing on any other address.
// Room codes and keys travel in page addresses, so only the path and campaign tags are reported.
(() => {
  const MEASUREMENT_ID = 'G-T3ZF5GNWD1';
  if (location.hostname !== 'musepiano.ca' || !navigator.onLine || new URLSearchParams(location.search).get('library') === '1') return;

  const publicAddress = (address) => {
    const url = new URL(address);
    const kept = [...url.searchParams].filter(([name]) => name.startsWith('utm_'));
    const query = new URLSearchParams(kept).toString();
    return `${url.protocol}//${url.host}${url.pathname}` + (query && `?${query}`);
  };

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  // Before 'js': Google's tag sends the first page view as soon as it reads that command.
  gtag('set', {
    page_location: publicAddress(location.href),
    page_referrer: document.referrer && publicAddress(document.referrer),
    // The join page's own title contains the room code.
    page_title: location.pathname.startsWith('/join') ? 'Join a karaoke room' : 'MusePiano',
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  });
  gtag('js', new Date());
  gtag('config', MEASUREMENT_ID);

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  document.head.append(script);
})();
