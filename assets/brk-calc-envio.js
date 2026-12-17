/*
 * BRK — "Calcular envio" no carrinho e no minicart.
 * Usa a mesma cotação da Shopify que o checkout usa para o carrinho (/cart/shipping_rates.json, que consulta a
 * Intelipost). O estado (UF) é obrigatório nessa chamada: sai do CEP pelo ViaCEP e, se ele não responder, pela faixa
 * de CEP de cada UF. País fixo: Brasil.
 */
(function () {
  if (window.__brkCalcEnvio) return;
  window.__brkCalcEnvio = true;

  /*
   * Regras exibidas nas duas calculadoras (produto e carrinho/minicart):
   * - Campanha: frete grátis a partir do valor configurado no tema ("Frete grátis a partir de", free_shipping_minimum,
   *   o mesmo da barra do carrinho; valor do carrinho com descontos) até 25/12/2026, horário de Brasília. A opção mais
   *   barata aparece como
   *   "Grátis", como o checkout aplica. Depois da data, a regra se desliga sozinha.
   * - Fabricação: com a tag "prazo_producao", o prazo mostrado é o total (transportadora + 10 dias úteis de fabricação)
   *   com "(inclui 10 Dias Úteis de Fabricação)". No carrinho, a cotação da Shopify já traz o total (medido em
   *   11/12/2026: o mesmo CEP sobe de 6 para 18 dias com item de fabricação); no produto, o Kokfy traz só a
   *   transportadora e os 10 dias são somados aqui.
   */
  var REGRAS = {
    // snippets/brk-ab-frete.liquid publica o valor do tema; 0 ou vazio desliga a regra.
    freteGratisAcima: Number(window.BRK_FRETE_GRATIS_ACIMA) || 0,
    freteGratisAte: '2026-12-25T23:59:59-03:00',
    tagFabricacao: 'prazo_producao',
    diasFabricacao: 10,
    textoFabricacao: '(inclui 10 Dias Úteis de Fabricação)'
  };

  function campanhaAtiva(valor) {
    return REGRAS.freteGratisAcima > 0 && Date.now() <= new Date(REGRAS.freteGratisAte).getTime() &&
      valor >= REGRAS.freteGratisAcima;
  }

  // Índice da opção mais barata (preço numérico) ou -1.
  function maisBarata(precos) {
    var idx = -1, min = Infinity;
    precos.forEach(function (p, i) { if (p != null && p < min) { min = p; idx = i; } });
    return idx;
  }

  // Carrinho atual: valor (com descontos) e se algum produto tem a tag de fabricação.
  var cacheTags = {};
  function infoCarrinho() {
    var raiz = (window.Shopify && Shopify.routes ? Shopify.routes.root : '/');
    return fetch(raiz + 'cart.js', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (c) {
        var handles = [];
        (c.items || []).forEach(function (i) { if (i.handle && handles.indexOf(i.handle) < 0) handles.push(i.handle); });
        return Promise.all(handles.map(function (h) {
          if (cacheTags[h]) return Promise.resolve(cacheTags[h]);
          return fetch(raiz + 'products/' + h + '.js').then(function (r) { return r.json(); })
            .then(function (p) { cacheTags[h] = p.tags || []; return cacheTags[h]; })
            .catch(function () { return []; });
        })).then(function (listas) {
          return {
            valor: (c.total_price || 0) / 100,
            fabricacao: listas.some(function (t) { return t.indexOf(REGRAS.tagFabricacao) >= 0; })
          };
        });
      })
      .catch(function () { return { valor: 0, fabricacao: false }; });
  }

  // Faixas de CEP por UF (Correios), usadas quando o ViaCEP não responde.
  var FAIXAS = [
    [1000, 19999, 'SP'], [20000, 28999, 'RJ'], [29000, 29999, 'ES'], [30000, 39999, 'MG'],
    [40000, 48999, 'BA'], [49000, 49999, 'SE'], [50000, 56999, 'PE'], [57000, 57999, 'AL'],
    [58000, 58999, 'PB'], [59000, 59999, 'RN'], [60000, 63999, 'CE'], [64000, 64999, 'PI'],
    [65000, 65999, 'MA'], [66000, 68899, 'PA'], [68900, 68999, 'AP'], [69000, 69299, 'AM'],
    [69300, 69399, 'RR'], [69400, 69899, 'AM'], [69900, 69999, 'AC'], [70000, 72799, 'DF'],
    [72800, 72999, 'GO'], [73000, 73699, 'DF'], [73700, 76799, 'GO'], [76800, 76999, 'RO'],
    [77000, 77999, 'TO'], [78000, 78899, 'MT'], [79000, 79999, 'MS'], [80000, 87999, 'PR'],
    [88000, 89999, 'SC'], [90000, 99999, 'RS']
  ];

  function ufPorFaixa(cep) {
    var n = parseInt(cep.slice(0, 5), 10);
    for (var i = 0; i < FAIXAS.length; i++) {
      if (n >= FAIXAS[i][0] && n <= FAIXAS[i][1]) return FAIXAS[i][2];
    }
    return '';
  }

  function digitos(v) { return String(v || '').replace(/\D/g, '').slice(0, 8); }
  function mascara(v) { var d = digitos(v); return d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d; }

  function moeda(v) {
    var n = parseFloat(v);
    if (!n) return 'Grátis';
    return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  // Prazo da transportadora em dias úteis, no mesmo formato da calculadora do produto.
  function prazo(rate) {
    var dias = rate.delivery_days || [];
    if (!dias.length) return '';
    var a = dias[0], b = dias[dias.length - 1];
    var txt = a === b ? String(b) : a + ' a ' + b;
    return txt + (b === 1 ? ' dia útil' : ' dias úteis');
  }

  // somar: true quando o prazo base é só o da transportadora (Kokfy); false quando já vem com a fabricação (carrinho).
  function textoPrazo(base, fabricacao, somar) {
    if (!fabricacao) return base;
    if (!base) return REGRAS.textoFabricacao;
    var total = somar ? base.replace(/\d+/g, function (n) { return String(parseInt(n, 10) + REGRAS.diasFabricacao); }) : base;
    return total + ' ' + REGRAS.textoFabricacao;
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function viaCep(cep) {
    var ctrl = 'AbortController' in window ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, 3000) : null;
    return fetch('https://viacep.com.br/ws/' + cep + '/json/', ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { return r.json(); })
      .then(function (j) { if (t) clearTimeout(t); return j && !j.erro ? j : null; })
      .catch(function () { if (t) clearTimeout(t); return null; });
  }

  function container(el) { return el.closest('#shipping, cart-estimate'); }

  // Último CEP calculado em cada lugar, para refazer o cálculo quando o tema redesenha o carrinho.
  var estado = { minicart: null, cart: null };

  function calcular(box) {
    var input = box.querySelector('input[name="address[zip]"]');
    var botao = box.querySelector('button[data-action="shipping"]');
    var saida = box.querySelector('.addon-message');
    var cep = digitos(input && input.value);
    if (!saida) return;
    saida.className = 'addon-message brk-calc__saida';
    if (cep.length !== 8) {
      saida.classList.add('is-erro');
      saida.innerHTML = '<p class="brk-calc__aviso">Digite um CEP válido com 8 números.</p>';
      if (input) input.focus();
      return;
    }
    try { localStorage.setItem('brk_calc_envio_cep', cep); } catch (e) {}
    box.dataset.brkCep = cep;
    estado[box.matches('cart-estimate') ? 'cart' : 'minicart'] = cep;
    if (botao) { botao.disabled = true; botao.classList.add('is-carregando'); }
    saida.innerHTML = '<p class="brk-calc__aviso">Calculando…</p>';

    viaCep(cep).then(function (end) {
      var uf = (end && end.uf) || ufPorFaixa(cep);
      var lugar = end ? end.localidade + ' - ' + end.uf : uf;
      var url = (window.Shopify && Shopify.routes ? Shopify.routes.root : '/') +
        'cart/shipping_rates.json?shipping_address%5Bzip%5D=' + mascara(cep) +
        '&shipping_address%5Bcountry%5D=Brazil&shipping_address%5Bprovince%5D=' + encodeURIComponent(uf);
      return Promise.all([
        fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { return r.json(); }),
        infoCarrinho()
      ]).then(function (res) { render(saida, res[0], lugar, cep, res[1]); });
    }).catch(function () {
      saida.classList.add('is-erro');
      saida.innerHTML = '<p class="brk-calc__aviso">Não foi possível calcular agora. Tente de novo.</p>';
    }).then(function () {
      if (botao) { botao.disabled = false; botao.classList.remove('is-carregando'); }
    });
  }

  function render(saida, j, lugar, cep, info) {
    info = info || { valor: 0, fabricacao: false };
    if (j && j.shipping_rates) {
      if (!j.shipping_rates.length) {
        saida.classList.add('is-aviso');
        saida.innerHTML = '<p class="brk-calc__aviso">Sem opção de entrega para este CEP.</p>';
        return;
      }
      var gratis = campanhaAtiva(info.valor)
        ? maisBarata(j.shipping_rates.map(function (r) { return parseFloat(r.price); }))
        : -1;
      var itens = j.shipping_rates.map(function (r, i) {
        var pz = textoPrazo(prazo(r), info.fabricacao, false);
        return '<li class="brk-calc__opcao"><span class="brk-calc__nome">' + esc(r.name) +
          (pz ? '<small>' + esc(pz) + '</small>' : '') + '</span><strong class="brk-calc__preco">' +
          esc(i === gratis ? 'Grátis' : moeda(r.price)) + '</strong></li>';
      }).join('');
      saida.innerHTML = '<p class="brk-calc__destino">Entrega para ' + esc(lugar) + ' · ' + mascara(cep) + '</p>' +
        '<ul class="brk-calc__lista">' + itens + '</ul>';
      return;
    }
    var msgs = [];
    if (j && typeof j === 'object') {
      Object.keys(j).forEach(function (k) { msgs = msgs.concat(j[k]); });
    }
    saida.classList.add('is-erro');
    saida.innerHTML = '<p class="brk-calc__aviso">' + esc(msgs[0] || 'Não foi possível calcular para este CEP.') + '</p>';
  }

  function abrir(gatilho) {
    var ctx = gatilho.getAttribute('data-brk-calc-envio');
    if (ctx === 'cart') {
      var est = gatilho.closest('cart-estimate') || document.querySelector('cart-estimate');
      if (!est) return;
      var aberto = est.classList.toggle('brk-calc--aberto');
      if (!aberto) estado.cart = null;
      gatilho.setAttribute('aria-expanded', aberto ? 'true' : 'false');
      if (aberto) preencher(est);
      return;
    }
    var raiz = gatilho.closest('.minicart__wrapper') || document;
    var pop = raiz.querySelector('.cart__addon-content#shipping') || document.querySelector('.cart__addon-content#shipping');
    if (!pop) return;
    pop.classList.add('is-open');
    // O "Cancelar" do tema procura um botão com .open no minicart para desmarcar.
    gatilho.classList.add('open');
    gatilho.setAttribute('aria-expanded', 'true');
    preencher(pop);
  }

  // Página do carrinho: fecha o bloco aberto pelo gatilho.
  function fecharCarrinho(el) {
    var est = el.closest('cart-estimate');
    if (!est) return;
    est.classList.remove('brk-calc--aberto');
    estado.cart = null;
    var g = est.querySelector('[data-brk-calc-envio]');
    if (g) g.setAttribute('aria-expanded', 'false');
  }

  function preencher(box) {
    var input = box.querySelector('input[name="address[zip]"]');
    if (!input) return;
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('maxlength', '9');
    input.setAttribute('placeholder', 'Digite seu CEP');
    if (!input.value) {
      try { var salvo = localStorage.getItem('brk_calc_envio_cep'); if (salvo) input.value = mascara(salvo); } catch (e) {}
    }
    setTimeout(function () { input.focus(); }, 150);
  }

  document.addEventListener('click', function (ev) {
    var g = ev.target.closest('[data-brk-calc-envio]');
    if (g) { ev.preventDefault(); abrir(g); return; }
    var b = ev.target.closest('button[data-action="shipping"]');
    if (b && container(b)) {
      // Substitui o cálculo antigo do tema (mesmo endpoint) para mostrar preço e prazo.
      ev.preventDefault();
      ev.stopImmediatePropagation();
      calcular(container(b));
      return;
    }
    var f = ev.target.closest('[data-brk-calc-fechar]');
    if (f) {
      ev.preventDefault();
      var popF = f.closest('.cart__addon-content');
      // No minicart, o "X" aciona o "Cancelar" do próprio tema, que fecha a janela e desmarca o botão de origem.
      var cancelar = popF && popF.querySelector('.addon-actions .btn-cancel');
      if (cancelar) { cancelar.click(); return; }
      fecharCarrinho(f);
      return;
    }
    var c = ev.target.closest('#shipping .btn-cancel');
    if (c && c.closest('cart-estimate')) {
      ev.preventDefault();
      fecharCarrinho(c);
      return;
    }
    if (c) {
      estado.minicart = null;
      document.querySelectorAll('[data-brk-calc-envio]').forEach(function (x) { x.setAttribute('aria-expanded', 'false'); });
    }
  }, true);

  document.addEventListener('input', function (ev) {
    var i = ev.target;
    if (i.matches && i.matches('input[name="address[zip]"]') && container(i)) i.value = mascara(i.value);
  }, true);

  document.addEventListener('keydown', function (ev) {
    var i = ev.target;
    if (ev.key === 'Enter' && i.matches && i.matches('input[name="address[zip]"]') && container(i)) {
      ev.preventDefault();
      calcular(container(i));
    }
  }, true);
  /*
   * Página do produto: a calculadora é o app Kokfy (código fechado). Quando ele mostra as opções, aplica as mesmas
   * regras: a mais barata fica "Grátis" se o produto (preço da variante × quantidade) passar do valor da campanha, e o
   * produto com a tag de fabricação ganha o aviso de dias ao lado do prazo.
   */
  function precoTexto(t) {
    var m = String(t || '').replace(/[^\d,]/g, '').replace(',', '.');
    var n = parseFloat(m);
    return isNaN(n) ? null : n;
  }

  // Dados do produto (snippets/brk-frete-produto.liquid): tag de fabricação e preço de cada variante.
  function dadosProduto() {
    var el = document.getElementById('brk-frete-produto');
    try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
  }

  function valorProduto(dados) {
    var precos = (dados && dados.variantes) || {};
    // Formulário principal do produto (os cartões de upsell também têm formulário de compra).
    var form = document.querySelector('form[id^="product-form"] [name="id"]') ||
      document.querySelector('form[action*="/cart/add"] [name="id"]');
    var id = form ? form.value : '';
    var qtdEl = document.querySelector('form[action*="/cart/add"] [name="quantity"], .product-detail input[name="quantity"]');
    var qtd = Math.max(1, parseInt(qtdEl && qtdEl.value, 10) || 1);
    var centavos = precos[id] != null ? precos[id] : (Object.keys(precos).length ? precos[Object.keys(precos)[0]] : 0);
    return centavos / 100 * qtd;
  }

  // O Kokfy também escreve "+ N dias úteis de produção" no prazo; fica só o aviso da regra da tag.
  var RE_PRODUCAO_APP = /\s*\+\s*\d+\s*dias?\s*úte(is|l)\s*de\s*produção/gi;

  function ajustarKokfy(raiz, dados) {
    var lista = raiz.querySelector('#calc-carrier ul');
    if (!lista) return;
    var itens = Array.prototype.slice.call(lista.children);
    var fabricacao = !!(dados && dados.fabricacao);
    var precos = itens.map(function (li) {
      var el = li.querySelector('.ship-price') || li.lastElementChild;
      if (!el) return null;
      if (!el.dataset.brkPreco) el.dataset.brkPreco = el.textContent.trim();
      return precoTexto(el.dataset.brkPreco);
    });
    var gratis = campanhaAtiva(valorProduto(dados)) ? maisBarata(precos) : -1;
    itens.forEach(function (li, i) {
      var nome = li.querySelector('.ship-name') || li.firstElementChild;
      var data = nome && nome.children.length > 1 ? nome.children[1] : null;
      if (data) {
        // Guarda o prazo original do app para não somar de novo a cada mudança no DOM.
        // Se o texto (sem o acréscimo do app) já é o que escrevemos, mantém a base: o app pode reescrever depois de nós.
        var limpo = data.textContent.replace(RE_PRODUCAO_APP, '').replace(/\s+/g, ' ').trim();
        if (!data.dataset.brkBase || limpo !== data.dataset.brkAlvo) data.dataset.brkBase = limpo;
        var alvo = textoPrazo(data.dataset.brkBase, fabricacao, true);
        data.dataset.brkAlvo = alvo;
        if (data.textContent !== alvo) data.textContent = alvo;
      }
      var preco = li.querySelector('.ship-price') || li.lastElementChild;
      if (preco) {
        var txt = i === gratis ? 'Grátis' : preco.dataset.brkPreco;
        if (txt && preco.textContent !== txt) preco.textContent = txt;
      }
    });
  }

  var TITULO_PRODUTO = 'Calcule o Frete do produto';

  function observarKokfy() {
    var dados = dadosProduto();
    if (!dados) return;
    var form = document.getElementById('formKokfyShipping');
    var raiz = form && (form.closest('.shopify-app-block') || form.parentElement);
    if (!raiz || raiz.dataset.brkObservado) return;
    raiz.dataset.brkObservado = '1';
    // Título do app: o mesmo nas três lojas, sem depender da configuração do bloco em cada modelo.
    var titulo = form.querySelector(':scope > span');
    if (titulo && titulo.textContent.trim() !== TITULO_PRODUTO) titulo.textContent = TITULO_PRODUTO;
    new MutationObserver(function () { ajustarKokfy(raiz, dados); }).observe(raiz, { childList: true, subtree: true, characterData: true });
    ajustarKokfy(raiz, dados);
  }


  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observarKokfy);
  else observarKokfy();
  /*
   * Carrinho mudou (quantidade, remover, adicionar): refaz o cálculo que estiver aberto, para o frete grátis e a
   * fabricação acompanharem o carrinho. Detecta as chamadas ao carrinho pela lista de recursos do navegador, sem
   * depender dos eventos de cada tema.
   */
  var RE_CARRINHO = /\/cart\/(change|update|add|clear)(\.js)?(\?|$)/;
  var aguardando = null;
  function naTela(el) {
    if (!el) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.left < window.innerWidth && r.right > 0;
  }

  function refazer(box, cep, gatilho) {
    var input = box.querySelector('input[name="address[zip]"]');
    if (!input) return;
    input.value = mascara(cep);
    if (gatilho) { gatilho.classList.add('open'); gatilho.setAttribute('aria-expanded', 'true'); }
    calcular(box);
  }

  function recalcularAbertos() {
    if (estado.minicart) {
      var gatilho = document.querySelector('.minicart__wrapper [data-brk-calc-envio="minicart"]');
      var pop = document.querySelector('.cart__addon-content#shipping');
      // Só reabre se o minicart continua aberto na tela (carrinho vazio não tem o gatilho).
      if (pop && naTela(gatilho)) { pop.classList.add('is-open'); refazer(pop, estado.minicart, gatilho); }
    }
    if (estado.cart) {
      var est = document.querySelector('cart-estimate');
      if (est) {
        est.classList.add('brk-calc--aberto');
        refazer(est, estado.cart, est.querySelector('[data-brk-calc-envio]'));
      }
    }
  }
  if ('PerformanceObserver' in window) {
    try {
      new PerformanceObserver(function (lista) {
        var mudou = lista.getEntries().some(function (e) { return RE_CARRINHO.test(e.name); });
        if (!mudou) return;
        clearTimeout(aguardando);
        // espera o tema terminar de redesenhar o carrinho
        aguardando = setTimeout(recalcularAbertos, 700);
      }).observe({ type: 'resource', buffered: false });
    } catch (e) {}
  }
})();
