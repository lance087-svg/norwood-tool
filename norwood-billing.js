(function (app) {
  'use strict';

  const money = cents => (cents / 100).toLocaleString('en-US', {style: 'currency', currency: 'USD'});
  const cents = amount => Math.round((Number(amount) || 0) * 100);
  const escape = value => app.nsEsc(value);
  const day = timestamp => Number.isFinite(timestamp) && timestamp > 0 ? new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York'}).format(timestamp) : '';
  const reviewers = ['Lance', 'Cleve'];
  let dialog;

  function transactions(invoice) {
    const history = invoice.paymentHistory || [];
    const entries = [{date: day(app.nsInvoiceCreatedAt(invoice)), amount: cents(invoice.grand), kind: 'Invoice'}];
    if (invoice.amountPaid > 0 && (!history.length || invoice.billingLegacyPaid)) {
      entries.push({date: entries[0].date, amount: -cents(invoice.billingLegacyPaid || invoice.amountPaid), kind: 'Prior recorded payment'});
    }
    history.filter(payment => payment.type !== 'net30' && payment.amount > 0).forEach(payment => {
      entries.push({date: day(payment.timestamp || Date.parse(payment.date)), amount: -cents(payment.amount), kind: 'Payment'});
      if (payment.voidedAt) entries.push({date: day(payment.voidedAt), amount: cents(payment.amount), kind: 'Payment reversal'});
    });
    (invoice.returnsHistory || []).forEach(credit => {
      entries.push({date: day(credit.timestamp || Date.parse(credit.date)), amount: -cents(credit.creditAmount), kind: 'Credit'});
    });
    return entries.map(entry => ({...entry, invoice: invoice.quoteNum}));
  }

  function statement(invoices, month) {
    const entries = invoices.flatMap(transactions);
    if (entries.some(entry => !entry.date)) throw new Error('An invoice or payment has no valid date. Check its history before printing.');
    const opening = entries.filter(entry => entry.date.slice(0, 7) < month).reduce((sum, entry) => sum + entry.amount, 0);
    const activity = entries.filter(entry => entry.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
    return {opening, activity, closing: activity.reduce((sum, entry) => sum + entry.amount, opening)};
  }

  function customerKey(invoice) {
    const {co, name, email, phone} = invoice.customer || {};
    const normalize = input => String(input || '').toLowerCase().trim().replace(/\s+/g, ' ');
    return co ? 'company:' + normalize(co) : [normalize(name), normalize(email), String(phone || '').replace(/\D/g, '')].join('|');
  }

  function print(title, body) {
    const page = app.open('', '_blank');
    if (!page) throw new Error('Allow pop-ups to print.');
    page.opener = null;
    page.document.write('<!doctype html><html lang="en"><meta charset="utf-8"><title>' + escape(title) +
      '</title><style>body{font:16px system-ui;margin:36px}table{border-collapse:collapse;width:100%}td,th{padding:8px;text-align:left;border-bottom:1px solid #bbb}</style>' +
      '<h1>Norwood Supply</h1><h2>' + escape(title) + '</h2>' + body + '</html>');
    page.document.close();
    page.focus();
    page.print();
  }

  async function cloudInvoices() {
    if (!app._db) throw new Error('Cloud connection unavailable. Try again when connected.');
    const snapshot = await app._db.collection('ns_quotes').where('type', '==', 'invoice').get({source: 'server'});
    return snapshot.docs.map(doc => ({...doc.data(), cloudId: doc.id})).filter(invoice => !invoice.removed);
  }

  async function checkPayment(invoice, payment, reviewer, action, reason) {
    const db = app._db;
    const ref = db.collection('ns_quotes').doc(invoice.cloudId);
    await db.runTransaction(async transaction => {
      const doc = await transaction.get(ref);
      if (!doc.exists || doc.data().removed) throw new Error('Invoice is unavailable.');
      const current = doc.data();
      const entry = (current.paymentHistory || []).find(item => item.billingId === payment.billingId);
      if (!entry || entry.voidedAt || (entry.reviewedAt && action === 'review')) throw new Error('Payment already changed. Reload the list.');
      if (entry.receivedBy === reviewer && action === 'review') throw new Error('Choose the other reviewer for this payment.');
      const now = Date.now();
      if (action === 'review') Object.assign(entry, {reviewedBy: reviewer, reviewedAt: now});
      else if (action === 'flag') Object.assign(entry, {flaggedBy: reviewer, flaggedAt: now, discrepancy: reason});
      else Object.assign(entry, {voidedBy: reviewer, voidedAt: now, voidReason: reason});
      app.recomputePayment(current);
      transaction.update(ref, {
        paymentHistory: current.paymentHistory, timestamp: Math.max(now, (Number(current.timestamp) || 0) + 1),
        amountPaid: current.amountPaid, totalCredits: current.totalCredits, balanceDue: current.balanceDue,
        paymentStatus: current.paymentStatus, payment: current.payment, customer: current.customer
      });
    });
  }

  async function show() {
    const document = app.document;
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.style.cssText = 'width:min(850px,94vw);max-height:90vh;border:1px solid #d5c8a8;border-radius:10px;padding:22px;color:#192334';
      document.body.append(dialog);
    }
    dialog.innerHTML = '<h2>Billing &amp; payment review</h2><button class="btn" data-close>Close</button> <button class="btn" data-reload>Reload</button><p role="status" data-status>Loading cloud invoices…</p><div data-content></div>';
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    dialog.querySelector('[data-reload]').onclick = show;
    if (!dialog.open) dialog.showModal();
    const status = dialog.querySelector('[data-status]');
    const content = dialog.querySelector('[data-content]');
    try {
      const invoices = await cloudInvoices();
      const accounts = new Map();
      invoices.forEach(invoice => {
        const key = customerKey(invoice);
        if (key === '||') return;
        if (!accounts.has(key)) accounts.set(key, []);
        accounts.get(key).push(invoice);
      });
      const customers = [...accounts.values()].sort((a, b) => label(a[0]).localeCompare(label(b[0])));
      const payments = invoices.flatMap(invoice => (invoice.paymentHistory || [])
        .filter(payment => payment.billingId && !payment.voidedAt && !payment.reviewedAt)
        .map(payment => ({invoice, payment})))
        .sort((a, b) => String(a.payment.method).localeCompare(String(b.payment.method)) || b.payment.timestamp - a.payment.timestamp);
      content.innerHTML = '<h3>Month-end statement</h3><p><label>Customer <select data-account>' +
        customers.map((group, index) => '<option value="' + index + '">' + escape(label(group[0])) + '</option>').join('') +
        '</select></label> <label>Billing month <input type="month" data-month></label> <button class="btn" data-statement>Preview</button></p>' +
        '<div data-preview></div><h3>Payments to check</h3><p><label>Reviewing as <select data-reviewer><option value="">Select reviewer</option>' +
        reviewers.map(name => '<option>' + name + '</option>').join('') + '</select></label></p>' +
        (payments.length ? payments.map(({invoice, payment}, index) =>
          '<section style="padding:12px 0;border-bottom:1px solid #ddd"><strong>' + escape(payment.method) + ' · ' + money(cents(payment.amount)) +
          '</strong> · ' + escape(label(invoice)) + ' · ' + escape(invoice.quoteNum) + '<p>' + escape(payment.date) + ' · Taken by ' + escape(payment.receivedBy) +
          (payment.notes ? ' · Ref ' + escape(payment.notes) : '') + '</p>' +
          (payment.discrepancy ? '<p>Flagged · ' + escape(payment.discrepancy) + '</p>' : '') +
          '<button class="btn" data-action="review" data-index="' + index + '">Mark reviewed</button> ' +
          '<button class="btn" data-action="flag" data-index="' + index + '">Flag discrepancy</button> ' +
          '<button class="btn" data-action="void" data-index="' + index + '">Reverse</button></section>').join('') : '<p>No new payments waiting for review.</p>');
      status.textContent = '';
      const month = content.querySelector('[data-month]');
      month.value = day(Date.now()).slice(0, 7);
      const reviewer = content.querySelector('[data-reviewer]');
      if (reviewers.includes(app.nsActingAs())) reviewer.value = app.nsActingAs();
      content.querySelector('[data-statement]').onclick = () => {
        const group = customers[Number(content.querySelector('[data-account]').value)];
        if (!group || !month.value) return;
        let result;
        try { result = statement(group, month.value); } catch (error) { status.textContent = error.message; return; }
        const title = label(group[0]) + ' · Statement · ' + month.value;
        const body = '<p>Previous balance <strong>' + money(result.opening) + '</strong></p><table><thead><tr><th>Date</th><th>Invoice</th><th>Activity</th><th>Amount</th></tr></thead><tbody>' +
          result.activity.map(row => '<tr><td>' + escape(row.date) + '</td><td>' + escape(row.invoice) + '</td><td>' + escape(row.kind) +
            '</td><td>' + money(row.amount) + '</td></tr>').join('') + '</tbody></table><p>Total due <strong>' + money(result.closing) + '</strong></p>';
        const preview = content.querySelector('[data-preview]');
        preview.innerHTML = '<h4>' + escape(title) + '</h4>' + body + '<button class="btn">Print statement</button>';
        preview.querySelector('button').onclick = () => {
          try { print(title, body); } catch (error) { status.textContent = error.message; }
        };
      };
      content.querySelectorAll('[data-action]').forEach(button => {
        button.onclick = async () => {
          const {action, index} = button.dataset;
          const {invoice, payment} = payments[index];
          if (!reviewers.includes(reviewer.value)) { status.textContent = 'Select Lance or Cleve to continue.'; return; }
          const reason = action === 'review' ? '' : (app.prompt(action === 'flag' ? 'Describe the discrepancy' : 'Why are you reversing this payment?') || '').trim();
          if (action !== 'review' && !reason) return;
          button.disabled = true;
          try {
            await checkPayment(invoice, payment, reviewer.value, action, reason);
            show();
          } catch (error) {
            status.textContent = error.message;
            button.disabled = false;
          }
        };
      });
    } catch (error) {
      status.textContent = error.message;
    }
  }

  function label(invoice) {
    const customer = invoice.customer || {};
    return customer.co || [customer.name, customer.email || customer.phone].filter(Boolean).join(' · ') || 'Customer';
  }

  app.NorwoodBilling = {
    show, statement, checkPayment,
    receipt(invoice, payment) {
      print('Payment receipt · ' + invoice.quoteNum,
        '<p>' + escape(label(invoice)) + '</p><p>' + escape(payment.date) + ' · ' + escape(payment.method) +
        ' · Received by ' + escape(payment.receivedBy) + '</p><p>Payment received <strong>' + money(cents(payment.amount)) +
        '</strong></p><p>Remaining balance ' + money(cents(app.nsPayState(invoice).balance)) + '</p>');
    }
  };
})(window);
