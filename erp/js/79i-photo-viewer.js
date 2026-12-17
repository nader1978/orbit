
/* ORBIT MOBILE — tap any photo to see it big (port of the Power Apps image viewer: dark overlay, picture, "Tap to close"). */
(function () {
  'use strict';
  let box = null;
  const close = () => { if (box) { box.remove(); box = null; } };
  document.addEventListener('click', e => {
    if (box) { close(); e.preventDefault(); e.stopPropagation(); return; }
    const m = document.getElementById('mob'), im = e.target && e.target.closest && e.target.closest('img'); if (!m || !im || !m.contains(im)) return;
    if (im.closest('button,a,.mx-phadd,[data-nozoom]') || !im.src) return;
    const r = im.getBoundingClientRect(); if (r.width < 48 || r.height < 48) return;   /* icons and logos are not photos */
    e.preventDefault(); e.stopPropagation();
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;touch-action:manipulation';
    box.innerHTML = '<img alt="" style="max-width:100%;max-height:calc(100% - 60px);object-fit:contain;border-radius:10px"><div style="color:#fff;opacity:.85;font:600 14px Segoe UI,Arial,sans-serif;margin-top:14px">Tap to close</div>';
    box.firstChild.src = im.currentSrc || im.src; document.body.appendChild(box);
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
})();

