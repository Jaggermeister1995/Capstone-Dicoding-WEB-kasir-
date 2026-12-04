import { useEffect, useMemo, useState } from "react";
import { readTransactions, subscribeToTransactions } from "../../services/transactionStorage.js";

const DAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const PLATFORM_NAMES = ["GoFood", "GrabFood", "ShopeeFood"];
const PIE_COLORS = ["#873843", "#d19a52", "#788b68", "#b9a39a"];
const RANGE_CONFIG = {
  today: { days: 1 },
  week: { days: 7 },
  month: { days: 30 },
};

const rupiah = (amount) => "Rp" + Math.round(Number(amount) || 0).toLocaleString("id-ID");
const dateKey = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0"),
].join("-");
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const shiftDays = (date, amount) => {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + amount);
  return shifted;
};
const mondayIndex = (date) => (date.getDay() + 6) % 7;
const transactionTotal = (rows) => rows.reduce((sum, transaction) => sum + Number(transaction.total || 0), 0);
const percentageChange = (current, previous) => previous
  ? ((current - previous) / previous * 100).toFixed(1).replace(".", ",") + "%"
  : current ? "100,0%" : "0,0%";

function BarChart({ values, labels, selectedIndex = -1, pink = false, testId }) {
  const max = Math.max(250000, Math.ceil(Math.max(...values, 0) / 250000) * 250000);
  const lines = [max / 4, max / 2, max * 3 / 4];

  return (
    <div className={pink ? "chart chart--sm" : "chart"} data-testid={testId}>
      {lines.map((value) => (
        <div className="gl" key={value} style={{ bottom: value / max * 100 + "%" }}>
          <span>{value >= 1000000 ? "1,0 jt" : value / 1000 + " rb"}</span>
        </div>
      ))}
      <div className="bars">
        {values.map((value, index) => (
          <div className="bar-col" key={labels[index]}>
            <span className="tip" style={{ bottom: value / max * 100 + "%" }}>{rupiah(value)}</span>
            <div
              className={"bar" + (pink ? " bar--pink" : "") + (selectedIndex === index ? " bar--sel" : "")}
              style={{ height: value / max * 100 + "%" }}
            />
            <em>{labels[index]}</em>
          </div>
        ))}
      </div>
    </div>
  );
}

function PieChart({ title, subtitle, entries }) {
  const count = entries.reduce((sum, entry) => sum + entry.count, 0);
  const total = entries.reduce((sum, entry) => sum + entry.total, 0);

  if (!count) {
    return (
      <section className="order-chart">
        <h3>{title}</h3>
        <p className="order-chart-subtitle">{subtitle}</p>
        <div className="pie-chart-content">
          <div className="order-pie is-empty" role="img" aria-label="Belum ada pesanan pada periode ini" />
          <div className="pie-legend"><p className="order-chart-empty">Belum ada pesanan pada periode ini.</p></div>
        </div>
      </section>
    );
  }

  const basisTotal = total || count;
  let progress = 0;
  const gradient = entries.map((entry, index) => {
    const value = total ? entry.total : entry.count;
    const start = progress;
    progress += value / basisTotal * 100;
    return PIE_COLORS[index % PIE_COLORS.length] + " " + start.toFixed(2) + "% " + progress.toFixed(2) + "%";
  }).join(", ");

  return (
    <section className="order-chart">
      <h3>{title}</h3>
      <p className="order-chart-subtitle">{subtitle}</p>
      <div className="pie-chart-content">
        <div
          className="order-pie"
          role="img"
          aria-label={entries.map((entry) => entry.label + ": " + rupiah(entry.total)).join(", ")}
          style={{ background: "conic-gradient(" + gradient + ")" }}
        />
        <div className="pie-legend">
          {entries.map((entry, index) => {
            const value = total ? entry.total : entry.count;
            const share = Math.round(value / basisTotal * 100);
            return (
              <div className="pie-legend-row" key={entry.label}>
                <span className="pie-legend-dot" style={{ background: PIE_COLORS[index % PIE_COLORS.length] }} />
                <span className="pie-legend-info"><b>{entry.label}</b><small>{entry.count} pesanan · {rupiah(entry.total)}</small></span>
                <strong>{share}%</strong>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function PaymentSummary({ transactions, todayKey }) {
  const todaysTransactions = transactions.filter((transaction) => transaction.date === todayKey);
  const counts = { cash: 0, qris: 0, transfer: 0, online: 0 };

  todaysTransactions.forEach((transaction) => {
    if (transaction.purchaseType === "Online" || String(transaction.paymentMethod || "").startsWith("Rekening via ")) counts.online += 1;
    else if (transaction.paymentMethod === "Tunai") counts.cash += 1;
    else if (transaction.paymentMethod === "QRIS") counts.qris += 1;
    else counts.transfer += 1;
  });

  const share = (count) => todaysTransactions.length ? Math.round(count / todaysTransactions.length * 100) + "%" : "0%";
  const cashEnd = counts.cash / (todaysTransactions.length || 1) * 100;
  const qrisEnd = cashEnd + counts.qris / (todaysTransactions.length || 1) * 100;
  const transferEnd = qrisEnd + counts.transfer / (todaysTransactions.length || 1) * 100;
  const donutBackground = todaysTransactions.length
    ? "conic-gradient(var(--maroon-2) 0 " + cashEnd + "%, var(--pink) " + cashEnd + "% " + qrisEnd + "%, #e8ddd7 " + qrisEnd + "% " + transferEnd + "%, #d19a52 " + transferEnd + "% 100%)"
    : "conic-gradient(#eee7e3 0 100%)";

  return (
    <section className="dashboard-panel pay" data-testid="payment-summary" aria-labelledby="paymentSummaryTitle">
      <header className="dashboard-panel-heading"><div><h2 id="paymentSummaryTitle">Metode pembayaran</h2><p>Komposisi transaksi hari ini</p></div></header>
      <div className="pay__body">
        <div className="donut" style={{ background: donutBackground }}><div><b>{todaysTransactions.length}</b><small>pesanan</small></div></div>
        <div className="payment-summary-details">
          <ul className="pay__list">
            <li><span className="dot" style={{ background: "var(--maroon-2)" }} /><span>Tunai</span><span>{share(counts.cash)}</span></li>
            <li><span className="dot" style={{ background: "var(--pink)" }} /><span>QRIS</span><span>{share(counts.qris)}</span></li>
            <li><span className="dot" style={{ background: "#e8ddd7" }} /><span>Transfer bank</span><span>{share(counts.transfer)}</span></li>
            <li><span className="dot" style={{ background: "#d19a52" }} /><span>Merchant online</span><span>{share(counts.online)}</span></li>
          </ul>
          <div className="pay__total">Total hari ini <b>{rupiah(transactionTotal(todaysTransactions))}</b></div>
        </div>
      </div>
    </section>
  );
}

export default function HalamanRingkasan() {
  const [transactions, setTransactions] = useState(readTransactions);
  const [rangeKey, setRangeKey] = useState("today");
  const [predictionOffset, setPredictionOffset] = useState(1);

  useEffect(() => subscribeToTransactions(setTransactions), []);

  const today = startOfDay(new Date());
  const todayKey = dateKey(today);
  const selectedRange = RANGE_CONFIG[rangeKey];
  const rangeStart = shiftDays(today, -(selectedRange.days - 1));
  const previousEnd = shiftDays(rangeStart, -1);
  const previousStart = shiftDays(previousEnd, -(selectedRange.days - 1));
  const currentRows = transactions.filter((transaction) => transaction.date >= dateKey(rangeStart) && transaction.date <= todayKey);
  const previousRows = transactions.filter((transaction) => transaction.date >= dateKey(previousStart) && transaction.date <= dateKey(previousEnd));
  const currentTotal = transactionTotal(currentRows);
  const previousTotal = transactionTotal(previousRows);
  const currentAverage = currentRows.length ? currentTotal / currentRows.length : 0;
  const previousAverage = previousRows.length ? previousTotal / previousRows.length : 0;

  const actualChart = useMemo(() => {
    const dates = Array.from({ length: 7 }, (_, index) => shiftDays(today, index - 6));
    const totalsByDate = new Map();
    transactions.forEach((transaction) => totalsByDate.set(transaction.date, (totalsByDate.get(transaction.date) || 0) + Number(transaction.total || 0)));
    return {
      values: dates.map((date) => totalsByDate.get(dateKey(date)) || 0),
      labels: dates.map((date) => DAYS[mondayIndex(date)]),
    };
  }, [transactions, todayKey]);

  const prediction = useMemo(() => {
    const start = shiftDays(today, -29);
    const totalsByDate = new Map();
    transactions
      .filter((transaction) => transaction.date >= dateKey(start) && transaction.date <= todayKey)
      .forEach((transaction) => totalsByDate.set(transaction.date, (totalsByDate.get(transaction.date) || 0) + Number(transaction.total || 0)));
    const weekdayTotals = Array(7).fill(0);
    const weekdayDays = Array(7).fill(0);

    for (let offset = 0; offset < 30; offset += 1) {
      const date = shiftDays(start, offset);
      const weekday = mondayIndex(date);
      weekdayTotals[weekday] += totalsByDate.get(dateKey(date)) || 0;
      weekdayDays[weekday] += 1;
    }
    return weekdayTotals.map((total, index) => weekdayDays[index] ? total / weekdayDays[index] : 0);
  }, [transactions, todayKey]);

  const predictedDate = shiftDays(today, predictionOffset);
  const predictedWeekday = mondayIndex(predictedDate);

  const orderTypeStats = useMemo(() => {
    const regular = currentRows.filter((transaction) => transaction.purchaseType !== "Online");
    const online = currentRows.filter((transaction) => transaction.purchaseType === "Online");
    const summarize = (label, rows) => ({ label, count: rows.length, total: transactionTotal(rows) });
    const platformEntries = PLATFORM_NAMES.map((platform) => summarize(platform, online.filter((transaction) => transaction.onlinePlatform === platform)));
    const otherPlatforms = online.filter((transaction) => !PLATFORM_NAMES.includes(transaction.onlinePlatform));
    if (otherPlatforms.length) platformEntries.push(summarize("Platform belum dicatat", otherPlatforms));
    return {
      type: [summarize("Reguler", regular), summarize("Online", online)],
      platform: platformEntries,
    };
  }, [currentRows]);

  const predictedValue = prediction[predictedWeekday] || 0;

  return (
    <main className="content dashboard-content" id="dashboardView">
      <section>
        <div className="sec-head dashboard-heading">
          <label className="select">
            <select value={rangeKey} onChange={(event) => setRangeKey(event.target.value)} style={{ minWidth: 170 }} data-testid="range-select" aria-label="Pilih periode ringkasan">
              <option value="today">Hari ini</option><option value="week">7 hari terakhir</option><option value="month">30 hari terakhir</option>
            </select>
            <svg className="i" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
          </label>
        </div>

        <div className="stats dashboard-kpis">
          <div className="card stat stat--primary" data-testid="stat-total">
            <div className="stat__head"><span className="ic-circle"><svg className="i" viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M7 17h10" /></svg></span>Total penjualan</div>
            <div className="stat__val">{rupiah(currentTotal)}</div>
            <div className="stat__foot"><span className="badge"><svg className="i" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{percentageChange(currentTotal, previousTotal)}</span><span>dari periode sebelumnya</span></div>
          </div>
          <div className="card stat-pair" data-testid="stat-orders-average">
            <div className="stat stat--compact stat-pair__item" data-testid="stat-orders">
              <div className="stat__head"><span className="ic-circle"><svg className="i" viewBox="0 0 24 24"><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M9 8h6M9 12h6M9 16h4" /></svg></span>Pesanan selesai</div>
              <div className="stat__val">{currentRows.length}</div>
              <div className="stat__foot"><span className="badge">{percentageChange(currentRows.length, previousRows.length)}</span>dari periode sebelumnya</div>
            </div>
            <div className="stat stat--compact stat-pair__item" data-testid="stat-avg">
              <div className="stat__head"><span className="ic-circle"><svg className="i" viewBox="0 0 24 24"><path d="M12 5v6M8 11h8M6 15h12M4 19h16" /></svg></span>Rata-rata pesanan</div>
              <div className="stat__val">{rupiah(currentAverage)}</div>
              <div className="stat__foot"><span className="badge">{percentageChange(currentAverage, previousAverage)}</span>dari periode sebelumnya</div>
            </div>
          </div>
        </div>

        <div className="dashboard-overview">
          <section className="dashboard-panel dashboard-sales-panel">
            <header className="dashboard-panel-heading"><div><h2>Penjualan harian</h2><p>Pergerakan omzet dalam 7 hari terakhir</p></div><span className="chart-legend"><i />Omzet</span></header>
            <BarChart values={actualChart.values} labels={actualChart.labels} testId="actual-chart" />
          </section>
          <PaymentSummary transactions={transactions} todayKey={todayKey} />
        </div>

        <section className="order-type-panel" aria-label="Statistik berdasarkan tipe pesanan">
          <header className="order-type-heading"><div><span className="dashboard-eyebrow">JENIS PESANAN</span><h2>Penjualan menurut tipe</h2><p>Rincian omzet untuk {rangeKey === "today" ? "Hari ini" : rangeKey === "week" ? "7 hari terakhir" : "30 hari terakhir"}</p></div></header>
          <div className="order-chart-grid">
            <PieChart title="Penjualan berdasarkan tipe pesanan" subtitle="Perbandingan omzet Reguler dan Online" entries={orderTypeStats.type} />
            <PieChart title="Penjualan pesanan online" subtitle="Perbandingan omzet per platform" entries={orderTypeStats.platform} />
          </div>
        </section>
      </section>

      <section className="pred-section">
        <div className="sec-head">
          <div><h2>Prediksi Penjualan</h2><p>Pilih tanggal prediksi dari besok hingga 30 hari ke depan.</p></div>
          <label className="select">
            <select value={predictionOffset} onChange={(event) => setPredictionOffset(Number(event.target.value))} style={{ minWidth: 226 }} data-testid="prediction-date-select" aria-label="Pilih tanggal prediksi">
              {Array.from({ length: 30 }, (_, index) => {
                const offset = index + 1;
                const date = shiftDays(today, offset);
                return <option value={offset} key={offset}>{date.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</option>;
              })}
            </select>
            <svg className="i" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
          </label>
        </div>
        <div className="card split">
          <div><BarChart values={prediction} labels={DAYS} selectedIndex={predictedWeekday} pink testId="prediction-chart" /><div style={{ height: 26 }} /></div>
          <div>
            <div className="est" data-testid="prediction-estimate">
              <span className="ic-circle"><svg className="i" viewBox="0 0 24 24"><path d="M5 16l4.5-4.5 3 3L19 8" /></svg></span>
              <div><small>Perkiraan omzet · {predictedDate.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</small><strong>{rupiah(predictedValue)}</strong></div>
            </div>
            <div className="attn"><h4>Perlu diperhatikan</h4><ul><li><span className="dot" style={{ background: "#b8643c", width: 8, height: 8 }} />Sambal tambahan tersisa 8 porsi.</li></ul></div>
          </div>
        </div>
      </section>
    </main>
  );
}
