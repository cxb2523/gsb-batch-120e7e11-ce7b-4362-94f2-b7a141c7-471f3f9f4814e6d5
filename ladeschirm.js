(() => {
  const schirm = document.getElementById("splash");
  if (!schirm) return;
  const balken = schirm.querySelector(".splash-bar i");
  const zeile = schirm.querySelector(".splash-stand");
  const sag = (de, en) => (window.WG ? WG.L(de, en) : de);
  const seit = performance.now();
  let stand = 0, offen = true, dateien = 0, beobachter = null;

  const FACH = "jw-ladestand";
  let vorher = "";

  try {
    const rest = JSON.parse(sessionStorage.getItem(FACH));
    sessionStorage.removeItem(FACH);
    if (rest && Date.now() - rest.wann < 20000) {
      schirm.querySelector(".splash-name").style.animation = "none";
      balken.style.transition = "none";
      ziehe(rest.weit);
      vorher = rest.text || "";
      void balken.offsetWidth;
      balken.style.transition = "";
    }
  } catch {}

  function ziehe(anteil) {
    if (anteil <= stand) return;
    stand = anteil;
    balken.style.width = `${stand * 100}%`;
  }

  function hilfe(text) {
    if (!offen || schirm.querySelector("button")) return;
    zeile.textContent = text;
    const nochmal = document.createElement("button");
    nochmal.type = "button";
    nochmal.textContent = sag("Neu laden", "Reload");
    nochmal.onclick = () => location.reload();
    schirm.append(nochmal);
  }

  const schluck = e => {
    if (!schirm.isConnected || e.target?.closest?.("#splash")) return;
    if (e.key === "F5" || e.key === "F12" || e.ctrlKey || e.metaKey) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  };
  const bruch = e => {
    if (e.target?.tagName === "SCRIPT" || e.error) hilfe(sag("Beim Laden ging etwas schief.", "Something went wrong while loading."));
  };
  addEventListener("keydown", schluck, true);
  addEventListener("error", bruch, true);
  const geduld = setTimeout(() => hilfe(sag("Das dauert ungewöhnlich lange.", "This is taking unusually long.")), 45000);

  zeile.textContent = vorher || sag("Spiel wird geladen", "Loading game");
  try {
    beobachter = new PerformanceObserver(liste => {
      dateien += liste.getEntries().filter(e => /\.m?js(\?|$)/.test(e.name)).length;
      ziehe(0.4 * (1 - Math.exp(-dateien / 32)));
    });
    beobachter.observe({ type: "resource", buffered: true });
  } catch {}

  window.LADE = {
    stufe(anteil, de, en) {
      beobachter?.disconnect();
      const neuland = anteil >= stand;
      ziehe(anteil);
      if (neuland && !schirm.querySelector("button")) zeile.textContent = sag(de, en);
      return new Promise(weiter => {
        setTimeout(weiter, 120);
        requestAnimationFrame(() => setTimeout(weiter));
      });
    },
    fertig() {
      if (!offen) return;
      offen = false;
      ziehe(1);
      clearTimeout(geduld);
      setTimeout(() => {
        removeEventListener("keydown", schluck, true);
        removeEventListener("error", bruch, true);
        schirm.classList.add("weg");
        setTimeout(() => schirm.remove(), 650);
      }, Math.max(280, 1100 - (performance.now() - seit)));
    },
    merke() {
      if (!offen) return;
      try { sessionStorage.setItem(FACH, JSON.stringify({ weit: stand, text: zeile.textContent, wann: Date.now() })); } catch {}
    },
    offen: () => offen
  };
})();
