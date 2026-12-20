/* TradingView embedded market tools; no trade execution or simulated prices. */
(() => {
  'use strict';
  const markets = [
    { symbol: 'OANDA:XAUUSD', label: 'Gold · XAU/USD', short: 'XAU/USD' },
    { symbol: 'COINBASE:BTCUSD', kraken: 'XBTUSD', coinbase: 'BTC-USD', label: 'Bitcoin · BTC/USD', short: 'BTC/USD' },
    { symbol: 'COINBASE:ETHUSD', kraken: 'ETHUSD', coinbase: 'ETH-USD', label: 'Ethereum · ETH/USD', short: 'ETH/USD' },
    { symbol: 'OANDA:EURUSD', label: 'Euro · EUR/USD', short: 'EUR/USD' },
    { symbol: 'OANDA:GBPUSD', label: 'Pound · GBP/USD', short: 'GBP/USD' }
  ];
  const periods = [
    { label: '15 minutes', chart: '15', analysis: '15m', minutes: 15 },
    { label: '1 hour', chart: '60', analysis: '1h', minutes: 60 },
    { label: '4 hours', chart: '240', analysis: '4h', minutes: 240 },
    { label: '1 day', chart: 'D', analysis: '1D', minutes: 1440 }
  ];
  const selected = { market: 1, period: 1 };
  const instances = [];
  function providerUrl(market) {
    return 'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(market.symbol);
  }

  async function getJSON(url, signal) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
    const timeout = setTimeout(stop, 10000);
    try {
      const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw Error('Data unavailable');
      return await response.json();
    } finally { clearTimeout(timeout); signal.removeEventListener('abort', stop); }
  }
  async function candlesFor(market, period, signal) {
    const minutes = period.minutes;
    try {
      const body = await getJSON('https://api.kraken.com/0/public/OHLC?pair=' + encodeURIComponent(market.kraken) + '&interval=' + minutes, signal);
      if (body.error?.length || !body.result) throw Error('Kraken unavailable');
      const rows = Object.entries(body.result).find(([k,v]) => k !== 'last' && Array.isArray(v))?.[1];
      const candles = (rows || []).map(r => ({ t:+r[0], o:+r[1], h:+r[2], l:+r[3], c:+r[4] })).filter(c => [c.t,c.o,c.h,c.l,c.c].every(Number.isFinite)).sort((a,b)=>a.t-b.t);
      if (candles.length < 55) throw Error('Not enough candles');
      return { candles, source: 'Kraken', fetched: Date.now() };
    } catch(err) {
      if (signal.aborted) throw err;
      const granularity = minutes === 240 ? 3600 : minutes * 60;
      const body = await getJSON('https://api.exchange.coinbase.com/products/' + market.coinbase + '/candles?granularity=' + granularity, signal);
      if (!Array.isArray(body)) throw Error('Coinbase unavailable');
      let candles = body.map(r => ({ t:+r[0], l:+r[1], h:+r[2], o:+r[3], c:+r[4] })).filter(c => [c.t,c.o,c.h,c.l,c.c].every(Number.isFinite)).sort((a,b)=>a.t-b.t);
      if (minutes === 240) {
        const groups = new Map();
        for (const c of candles) {
          const t = Math.floor(c.t / 14400) * 14400;
          if (!groups.has(t)) groups.set(t, { t, o:c.o, h:c.h, l:c.l, c:c.c, n:1 });
          else { const g = groups.get(t); g.h=Math.max(g.h,c.h);g.l=Math.min(g.l,c.l);g.c=c.c;g.n++; }
        }
        const now = Date.now()/1000;
        candles = [...groups.values()].filter(g => g.n===4 || g.t+14400>now);
      }
      if (candles.length < 55) throw Error('Not enough candles');
      return { candles, source: 'Coinbase', fetched: Date.now() };
    }
  }
  function ema(values, n) {
    const k=2/(n+1);
    let value=values[0];
    return values.map(v => (value=v*k+value*(1-k)));
  }
  function rsi(values, n=14) {
    let gain=0, loss=0;
    for(let i=1;i<=n;i++){const d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0);}
    gain/=n;loss/=n;
    for(let i=n+1;i<values.length;i++){const d=values[i]-values[i-1];gain=(gain*(n-1)+Math.max(d,0))/n;loss=(loss*(n-1)+Math.max(-d,0))/n;}
    return !loss ? (!gain ? 50 : 100) : 100-100/(1+gain/loss);
  }
  const priceFmt = v => Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  function drawCandles(canvas, candles) {
    if (!canvas.isConnected) return;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if(W<10||H<10) return;
    const ratio=Math.min(devicePixelRatio||1,2);
    canvas.width=Math.round(W*ratio);canvas.height=Math.round(H*ratio);
    const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);
    ctx.fillStyle='#14191a';ctx.fillRect(0,0,W,H);
    const rows=candles.slice(-Math.min(60,Math.max(22,Math.floor((W-66)/6))));
    const left=12,right=68,top=14,bottom=30,gw=W-left-right,gh=H-top-bottom;
    let low=Math.min(...rows.map(c=>c.l)),high=Math.max(...rows.map(c=>c.h)),pad=(high-low||high*.01)*.08;low-=pad;high+=pad;
    const y=p=>top+(high-p)/(high-low)*gh;
    const step=gw/rows.length;
    ctx.font='10px system-ui';ctx.textAlign='left';ctx.textBaseline='middle';
    for(let i=0;i<5;i++){const v=high-(high-low)*i/4,yy=y(v);ctx.strokeStyle='#2b3435';ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(W-right,yy);ctx.stroke();ctx.fillStyle='#a3b2b1';ctx.fillText(priceFmt(v),W-right+4,yy);}
    rows.forEach((c,i)=>{const xx=left+(i+.5)*step,color=c.c>=c.o?'#32d7a4':'#fb737e';ctx.strokeStyle=color;ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(xx,y(c.h));ctx.lineTo(xx,y(c.l));ctx.stroke();const h=Math.max(1,Math.abs(y(c.o)-y(c.c)));ctx.fillRect(xx-Math.max(1,step*.3),Math.min(y(c.o),y(c.c)),Math.max(2,step*.6),h);});
    const series=ema(candles.map(c=>c.c),20).slice(-rows.length);
    ctx.beginPath();ctx.strokeStyle='#ffb36c';ctx.lineWidth=1.4;series.forEach((v,i)=>{const xx=left+(i+.5)*step,yy=Math.min(top+gh,Math.max(top,y(v)));i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy)});ctx.stroke();
    ctx.fillStyle='#a3b2b1';ctx.textBaseline='middle';
    [0,Math.floor(rows.length/2),rows.length-1].forEach((i,j)=>{const d=new Date(rows[i].t*1000);const label=d.toLocaleDateString('en',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});ctx.textAlign=j===0?'left':j===2?'right':'center';ctx.fillText(label,left+(i/(rows.length-1))*gw,H-13);});
  }
  function nativeUI(chart, analysis, data, market, period) {
    const rows=data.candles, latest=rows.at(-1), now=Date.now()/1000;
    const closed=rows.filter(c=>c.t+period.minutes*60<=now), closes=closed.map(c=>c.c);
    chart.classList.add('sc-native');analysis.classList.add('sc-native');
    chart.innerHTML='<div class="sc-native-price"><strong></strong><small>Last traded candle price</small></div><canvas class="sc-native-canvas" role="img" aria-label="Candlestick price chart with EMA 20"></canvas><div class="sc-native-source"></div>';
    chart.querySelector('strong').textContent='$'+priceFmt(latest.c);
    chart.querySelector('.sc-native-source').textContent=data.source+' · '+period.label+' candles · EMA 20 (orange) · Updated '+new Date(data.fetched).toLocaleTimeString();
    const canvas=chart.querySelector('canvas');
    drawCandles(canvas,rows);
    const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>drawCandles(canvas,rows)):null;observer?.observe(canvas);
    if(closes.length<50){analysis.innerHTML='<div class="sc-trade-error">Waiting for sufficient closed candles to calculate indicators.</div>';return ()=>observer?.disconnect();}
    const last=closes.at(-1), e20=ema(closes,20).at(-1),e50=ema(closes,50).at(-1), r=rsi(closes), fast=ema(closes,12),slow=ema(closes,26),macd=fast.map((v,i)=>v-slow[i]),hist=macd.at(-1)-ema(macd,9).at(-1);
    const votes=[last>e20&&e20>e50?1:last<e20&&e20<e50?-1:0,r>=55&&r<70?1:r<=45&&r>30?-1:0,hist>0?1:hist<0?-1:0];
    const up=votes.filter(v=>v===1).length, down=votes.filter(v=>v===-1).length;
    const rating=up>=2?'Bullish':down>=2?'Bearish':'Neutral',kind=up>=2?'bull':down>=2?'bear':'neutral';
    analysis.innerHTML='<div class="sc-native-analysis"><div class="sc-native-rating '+kind+'"><strong>'+rating+'</strong><small>Rule-based technical reading</small></div><div class="sc-native-metrics"><div class="sc-native-metric"><span>RSI (14)</span><b>'+r.toFixed(1)+'</b></div><div class="sc-native-metric"><span>EMA (20)</span><b>'+priceFmt(e20)+'</b></div><div class="sc-native-metric"><span>EMA (50)</span><b>'+priceFmt(e50)+'</b></div><div class="sc-native-metric"><span>MACD histogram</span><b>'+hist.toFixed(2)+'</b></div></div><p class="sc-native-explain">Based on the most recent closed candle. Bullish or bearish requires two of the three trend, momentum and MACD rules to agree. This is not a trading instruction.</p></div>';
    return ()=>observer?.disconnect();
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
    root.innerHTML = '<div class="sc-trade-shell"><div class="sc-trade-bar"><div class="sc-trade-controls"><div class="sc-trade-control"><label for="'+id+'-market">Market</label><select id="'+id+'-market" data-market></select></div><div class="sc-trade-control"><label for="'+id+'-period">Timeframe</label><select id="'+id+'-period" data-period></select></div></div><div class="sc-trade-feed" data-feed>Waiting for market data</div></div><div class="sc-provider-help" data-help hidden>Gold and forex use an external chart provider. If a mobile browser blocks its frames, use Retry or Open market.</div><div class="sc-trade-grid"><article class="sc-trade-panel"><header class="sc-trade-panel-top"><h3>Price chart</h3><span data-market-label></span></header><div class="sc-trade-widget" data-chart></div></article><article class="sc-trade-panel"><header class="sc-trade-panel-top"><h3>Technical indicator</h3><span data-period-label></span></header><div class="sc-trade-widget" data-analysis></div></article></div><div class="sc-trade-notice"><span>Indicator ratings aggregate technical signals; they are not guaranteed trade outcomes.</span><button type="button" data-retry>Retry / refresh</button><a data-provider target="_blank" rel="noopener noreferrer">Open market</a></div></div>';
    const marketInput = root.querySelector('[data-market]'), periodInput = root.querySelector('[data-period]');
    markets.forEach((m, i) => marketInput.add(new Option(m.label, String(i))));
    periods.forEach((p, i) => periodInput.add(new Option(p.label, String(i))));
    const chart = root.querySelector('[data-chart]'), analysis = root.querySelector('[data-analysis]');
    let key = '', active = false, controller = null, timer = null, cleanup = null;
    const feed = root.querySelector('[data-feed]');
    function stopNative(){clearInterval(timer);timer=null;controller?.abort();controller=null;cleanup?.();cleanup=null;}
    function loading(){[chart,analysis].forEach(host=>{host.classList.add('sc-native');host.innerHTML='<div class="sc-trade-error">Loading current exchange data…</div>';});}
    function errorState(m){[chart,analysis].forEach(host=>{host.innerHTML='<div class="sc-trade-error"><span>Market data could not be loaded on this connection.</span><a href="'+providerUrl(m)+'" target="_blank" rel="noopener noreferrer">Open market on TradingView</a><span>Use Retry / refresh to try again.</span></div>';});}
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
      stopNative();
      [chart,analysis].forEach(host=>{host.dataset.generation=String((Number(host.dataset.generation)||0)+1);host.replaceChildren();host.classList.remove('sc-native');});
      root.querySelector('[data-help]').hidden=!!m.kraken;
      if(m.kraken){
        loading();feed.textContent='Connecting to exchange…';
        controller=new AbortController();const signal=controller.signal;let busy=false,hasData=false;
        async function refresh(){
          if(busy||signal.aborted||document.hidden)return;
          busy=true;
          try{const data=await candlesFor(m,p,signal);if(signal.aborted)return;cleanup?.();cleanup=nativeUI(chart,analysis,data,m,p);hasData=true;feed.textContent=data.source+' · refreshed '+new Date(data.fetched).toLocaleTimeString();}
          catch(e){if(signal.aborted)return;feed.textContent=hasData?'Connection lost · last fetched data':'Market feed unavailable';if(!hasData)errorState(m);}
          finally{busy=false;}
        }
        refresh();timer=setInterval(refresh,90000);return;
      }
      feed.textContent='TradingView · provider data';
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
      active = false; key = '';stopNative();
      [chart, analysis].forEach(host => {
        host.dataset.generation = String((Number(host.dataset.generation) || 0) + 1);
        host.replaceChildren();
      });
    }
    root.querySelector('[data-retry]').addEventListener('click',()=>{key='';activate();});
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