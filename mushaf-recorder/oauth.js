// Google sends the person back here. Hand the answer to the recorder on this device, clear the address, and close.
(() => { const v = (location.hash || location.search).slice(1); history.replaceState(null, '', location.pathname); if (v) { const c = new BroadcastChannel('mushaf-oauth'); c.postMessage(v); setTimeout(() => { c.close(); window.close(); }, 200); } })();
