/* TradingView embedded market tools; no trade execution or simulated prices. */
(() => {
  'use strict';
  const markets = [
    { symbol: 'OANDA:XAUUSD', label: 'Gold · XAU/USD', short: 'XAU/USD' },
    { symbol: 'COINBASE:BTCUSD', label: 'Bitcoin · BTC/USD', short: 'BTC/USD' },
    { symbol: 'COINBASE:ETHUSD', label: 'Ethereum · ETH/USD', short: 'ETH/USD' },
    { symbol: 'OANDA:EURUSD', label: 'Euro · EUR/USD', short: 'EUR/USD' },
    { symbol: 'OANDA:GBPUSD', label: 'Pound · GBP/USD', short: 'GBP/USD' }
  ];
  const periods = [
    { label: '15 minutes', chart: '15', analysis: '15m' },
    { label: '1 hour', chart: '60', analysis: '1h' },
    { label: '4 hours', chart: '240', analysis: '4h' },
    { label: '1 day', chart: 'D', analysis: '1D' }
  ];
  const selected = { market: 0, period: 1 };
  const instances = [];
  function providerUrl(market) {
    return 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(market.symbol);
  }
  function createWidget(host, kind, settings, market) {
    const generation = String((Number(host.dataset.generation) || 0) + 1);
    host.dataset.generation = generation;
    host.replaceChildren();
    const container = document.createElement('div');
    container.className = 'tradingview-widget-container';
    const widget = document.createElement('div');
    widget.className = 'tradingview-widget-container__widget';
    const loading = document.createElement('div');
    loading.className = 'sc-trade-loading';
    loading.textContent = 'Loading market data…';
    widget.append(loading);
    const credit = document.createElement('div');
    credit.className = 'tradingview-widget-copyright';
    const a = document.createElement('a');
    a.href = providerUrl(market);
    a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = market.short + ' on TradingView';
    credit.append(a);
    container.append(widget, credit);
    host.append(container);
    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.async = true;
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-' + kind + '.js';
    script.textContent = JSON.stringify(settings);
    function fail() {
      if (host.dataset.generation !== generation || !container.isConnected || container.querySelector('iframe')) return;
      if (!loading.isConnected) widget.append(loading);
      loading.replaceChildren(document.createTextNode('Market widget unavailable. '));
      const link = document.createElement('a');
      link.href = providerUrl(market); link.target = '_blank'; link.rel = 'noopener noreferrer';
      link.textContent = 'View market on TradingView';
      loading.append(link);
    }
    const observer = new MutationObserver(() => {
      if (container.querySelector('iframe')) { loading.remove(); observer.disconnect(); }
    });
    observer.observe(container, { childList: true, subtree: true });
    script.addEventListener('error', fail, { once: true });
    container.append(script);
    setTimeout(() => { fail(); observer.disconnect(); }, 14000);
  }
  function mount(root, id) {
    root.innerHTML = '<div class="sc-trade-shell"><div class="sc-trade-bar"><div class="sc-trade-controls"><div class="sc-trade-control"><label for="'+id+'-market">Market</label><select id="'+id+'-market" data-market></select></div><div class="sc-trade-control"><label for="'+id+'-period">Timeframe</label><select id="'+id+'-period" data-period></select></div></div><div class="sc-trade-feed">TradingView market feed</div></div><div class="sc-trade-grid"><article class="sc-trade-panel"><header class="sc-trade-panel-top"><h3>Price chart</h3><span data-market-label></span></header><div class="sc-trade-widget" data-chart></div></article><article class="sc-trade-panel"><header class="sc-trade-panel-top"><h3>Technical indicator</h3><span data-period-label></span></header><div class="sc-trade-widget" data-analysis></div></article></div><div class="sc-trade-notice"><span>Indicator ratings aggregate technical signals; they are not guaranteed trade outcomes.</span><a data-provider target="_blank" rel="noopener noreferrer">Open in TradingView</a></div></div>';
    const marketInput = root.querySelector('[data-market]'), periodInput = root.querySelector('[data-period]');
    markets.forEach((m, i) => marketInput.add(new Option(m.label, String(i))));
    periods.forEach((p, i) => periodInput.add(new Option(p.label, String(i))));
    const chart = root.querySelector('[data-chart]'), analysis = root.querySelector('[data-analysis]');
    let key = '', active = false;
    const api = { root, activate, deactivate };
    function activate() {
      if (!root.closest('.page.on')) return;
      active = true;
      marketInput.value = String(selected.market);
      periodInput.value = String(selected.period);
      const m = markets[selected.market], p = periods[selected.period];
      root.querySelector('[data-market-label]').textContent = m.short;
      root.querySelector('[data-period-label]').textContent = p.label;
      root.querySelector('[data-provider]').href = providerUrl(m);
      if (key === m.symbol + p.chart) return;
      key = m.symbol + p.chart;
      createWidget(chart, 'advanced-chart', {
        autosize: true, symbol: m.symbol, interval: p.chart, timezone: 'Etc/UTC', theme: 'dark',
        style: '1', locale: 'en', allow_symbol_change: false, hide_top_toolbar: true,
        hide_side_toolbar: true, calendar: false, support_host: 'https://www.tradingview.com'
      }, m);
      createWidget(analysis, 'technical-analysis', {
        interval: p.analysis, width: '100%', height: '100%', symbol: m.symbol, showIntervalTabs: false,
        displayMode: 'single', locale: 'en', colorTheme: 'dark', isTransparent: false
      }, m);
    }
    function deactivate() {
      if (!active) return;
      active = false; key = '';
      [chart, analysis].forEach(host => {
        host.dataset.generation = String((Number(host.dataset.generation) || 0) + 1);
        host.replaceChildren();
      });
    }
    marketInput.addEventListener('change', () => { selected.market = Number(marketInput.value); activate(); });
    periodInput.addEventListener('change', () => { selected.period = Number(periodInput.value); activate(); });
    return api;
  }
  document.querySelectorAll('[data-trading-terminal]').forEach((root, i) => {
    instances.push(mount(root, 'sc-terminal-' + i));
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) instances.find(i => i.root === entry.target)?.activate();
    }), { rootMargin: '180px 0px' });
    instances.forEach(i => io.observe(i.root));
  }
  function sync() {
    instances.forEach(i => {
      if (!i.root.closest('.page.on')) i.deactivate();
      else if (i.root.closest('#p-trading') || !('IntersectionObserver' in window)) i.activate();
    });
  }
  window.addEventListener('hashchange', () => requestAnimationFrame(sync));
  sync();
})();