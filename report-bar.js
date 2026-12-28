// The bar above the printed study, and the browser's own Save as PDF window.
document.getElementById('print').addEventListener('click', () => window.print());
window.studyReady = () => { document.getElementById('print').disabled = false; setTimeout(() => window.print(), 400); };
