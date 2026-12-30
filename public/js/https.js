// Browsers hold back functions that the player needs from a page opened over plain http, so go to https.
// A classic script, first in <head>, so that nothing else of the page starts before. Copies of the site on
// another address, such as one in a home network, may have no https and stay as they are.
if (location.protocol === 'http:' && location.hostname === 'musepiano.ca') {
  location.replace(`https:${location.href.slice('http:'.length)}`);
}
