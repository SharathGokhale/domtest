import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

const DEFAULT_API = process.env.EXPO_PUBLIC_API_BASE || 'http://localhost:3000';

const C = {
  bg: '#0b1220', panel: '#121b2e', panel2: '#18233a', line: '#24314d',
  text: '#e6ecf7', muted: '#8b9abb', pos: '#22c55e', neg: '#f43f5e', warn: '#f59e0b', accent: '#38bdf8',
};
const ACTION_COLOR = { BUY: C.pos, WATCH: C.warn, AVOID: C.neg };
const inr = (v) => (v == null ? '–' : '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const pct = (v) => (v == null ? '–' : `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}%`);
const winColor = (v) => (v >= 60 ? C.pos : v >= 50 ? C.warn : C.neg);

async function getJSON(base, path) {
  const res = await fetch(base.replace(/\/$/, '') + path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

export default function App() {
  const [api, setApi] = useState(DEFAULT_API);
  const [symbol, setSymbol] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root} edges={['top', 'left', 'right']}>
        <StatusBar style="light" />
        {symbol ? (
          <Detail api={api} symbol={symbol} onBack={() => setSymbol(null)} />
        ) : (
          <Picks api={api} onOpen={setSymbol} onSettings={() => setShowSettings((v) => !v)}
            settings={showSettings && <Settings api={api} onSave={(v) => { setApi(v); setShowSettings(false); }} />} />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function Settings({ api, onSave }) {
  const [value, setValue] = useState(api);
  return (
    <View style={[s.panel, { marginBottom: 12 }]}>
      <Text style={s.label}>Server address</Text>
      <TextInput value={value} onChangeText={setValue} autoCapitalize="none" autoCorrect={false}
        style={s.input} placeholder="http://192.168.1.10:3000" placeholderTextColor={C.muted} />
      <Pressable style={[s.btn, { marginTop: 8 }]} onPress={() => onSave(value.trim())}><Text style={s.btnText}>Save</Text></Pressable>
    </View>
  );
}

function Picks({ api, onOpen, onSettings, settings }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('ALL');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await getJSON(api, '/api/scan?limit=50')); } catch (e) { setError(e.message); }
    setLoading(false);
  }, [api]);
  useEffect(() => { load(); }, [load]);

  const picks = (data?.picks || []).filter((p) => filter === 'ALL' || p.action === filter);
  const submit = () => { const q = query.trim().toUpperCase(); if (q) { onOpen(q); setQuery(''); } };

  const header = (
    <View>
      <View style={s.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>NSE Strategy Picker</Text>
          <Text style={s.mutedSm}>Best strategy · entry · stoploss · target</Text>
        </View>
        <Pressable onPress={onSettings} hitSlop={10}><Text style={{ color: C.muted, fontSize: 22 }}>⚙︎</Text></Pressable>
      </View>
      {settings}
      <View style={s.searchRow}>
        <TextInput value={query} onChangeText={setQuery} onSubmitEditing={submit} autoCapitalize="characters"
          placeholder="Analyze a stock, e.g. TCS" placeholderTextColor={C.muted} style={[s.input, { flex: 1 }]} returnKeyType="search" />
        <Pressable style={s.btn} onPress={submit}><Text style={s.btnText}>Go</Text></Pressable>
      </View>
      {data?.dataSource?.includes('demo') && (
        <View style={s.banner}><Text style={{ color: '#fcd9a0', fontSize: 13 }}>Live data unreachable — showing synthetic demo prices.</Text></View>
      )}
      <View style={s.chips}>
        {['ALL', 'BUY', 'WATCH'].map((f) => (
          <Pressable key={f} onPress={() => setFilter(f)} style={[s.chip, filter === f && s.chipActive]}>
            <Text style={{ color: filter === f ? C.text : C.muted, fontSize: 13 }}>{f === 'ALL' ? 'All' : f === 'BUY' ? 'Buy signals' : 'Watchlist'}</Text>
          </Pressable>
        ))}
      </View>
      {error && <Text style={s.error}>{error}{'\n'}Check the server address (⚙︎).</Text>}
      {loading && !data && <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={s.page}
      data={picks}
      keyExtractor={(p) => p.symbol}
      ListHeaderComponent={header}
      refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={load} tintColor={C.accent} />}
      renderItem={({ item }) => <PickCard p={item} onPress={() => onOpen(item.symbol)} />}
      ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
    />
  );
}

function Badge({ action }) {
  const color = ACTION_COLOR[action] || C.muted;
  return <Text style={[s.badge, { color, backgroundColor: color + '26' }]}>{action}</Text>;
}

function WinCircle({ value, size = 56 }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: size / 14, borderColor: winColor(value), alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: C.text, fontWeight: '700', fontSize: size / 4 }}>{Math.round(value)}%</Text>
    </View>
  );
}

function Level({ label, value, color }) {
  return (
    <View style={s.level}>
      <Text style={s.levelLabel}>{label}</Text>
      <Text style={[s.levelValue, color && { color }]}>{value}</Text>
    </View>
  );
}

function PickCard({ p, onPress }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.panel, pressed && { borderColor: C.accent }]}>
      <View style={s.rowBetween}>
        <View style={{ flex: 1 }}>
          <Text style={s.sym}>{p.symbol}</Text>
          <Text style={s.mutedSm}>{p.name} · {p.sector}</Text>
        </View>
        <Badge action={p.action} />
      </View>
      <View style={[s.row, { marginVertical: 12, gap: 12 }]}>
        <WinCircle value={p.winChancePct} />
        <View style={{ flex: 1 }}>
          <Text style={s.label}>Strategy</Text>
          <Text style={s.strat}>{p.strategy.name}</Text>
          <Text style={s.mutedSm}>{p.strategy.wins}/{p.strategy.trades} past trades won</Text>
        </View>
      </View>
      <View style={s.levels}>
        <Level label="Open" value={inr(p.quote.open)} />
        <Level label="Close" value={inr(p.quote.close)} />
        <Level label="Stoploss" value={inr(p.tradePlan.stoploss)} color={C.neg} />
        <Level label="Target" value={inr(p.tradePlan.target1)} color={C.pos} />
      </View>
    </Pressable>
  );
}

function Detail({ api, symbol, onBack }) {
  const [a, setA] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    getJSON(api, `/api/analyze/${encodeURIComponent(symbol)}`).then(setA).catch((e) => setError(e.message));
  }, [api, symbol]);

  return (
    <ScrollView contentContainerStyle={s.page}>
      <Pressable onPress={onBack} hitSlop={10}><Text style={{ color: C.accent, marginBottom: 12, fontSize: 15 }}>← Back</Text></Pressable>
      {error && <Text style={s.error}>{error}</Text>}
      {!a && !error && <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />}
      {a && <DetailBody a={a} />}
    </ScrollView>
  );
}

function DetailBody({ a }) {
  const q = a.quote, t = a.tradePlan, st = a.strategy;
  return (
    <View style={{ gap: 12 }}>
      {a.dataSource === 'demo' && <View style={s.banner}><Text style={{ color: '#fcd9a0', fontSize: 13 }}>Synthetic demo data — not real prices.</Text></View>}
      <View style={s.rowBetween}>
        <View style={{ flex: 1 }}>
          <View style={[s.row, { gap: 8 }]}><Text style={[s.sym, { fontSize: 24 }]}>{a.symbol}</Text><Badge action={a.action} /></View>
          <Text style={s.mutedSm}>{a.name} · {a.sector} · {a.asOf}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ color: C.text, fontSize: 22, fontWeight: '700' }}>{inr(q.close)}</Text>
          <Text style={{ color: q.change >= 0 ? C.pos : C.neg }}>{q.change >= 0 ? '▲' : '▼'} {pct(q.changePct)}</Text>
        </View>
      </View>

      <View style={s.panel}>
        <Text style={s.h3}>Chosen strategy & win chance</Text>
        <View style={[s.row, { gap: 14 }]}>
          <WinCircle value={a.winChancePct} size={84} />
          <View style={{ flex: 1 }}>
            <Text style={[s.strat, { fontSize: 17 }]}>{st.name}</Text>
            <Text style={s.mutedSm}>{st.style} · won {st.wins} of {st.trades} trades</Text>
            <Text style={[s.mutedSm, { color: C.text, marginTop: 4 }]}>{st.description}</Text>
          </View>
        </View>
        <KV rows={[
          ['Historical win rate', `${st.winRate}%`],
          ['Avg return / trade', pct(st.avgReturnPct)],
          ['Profit factor', st.profitFactor ?? '∞'],
          ['Max drawdown', `${st.maxDrawdownPct}%`],
          ['Avg holding period', `${st.avgHoldDays} days`],
        ]} />
      </View>

      <View style={s.panel}>
        <Text style={s.h3}>Trade plan</Text>
        <View style={s.levels}>
          <Level label="Today's open" value={inr(q.open)} />
          <Level label="Today's close" value={inr(q.close)} />
          <Level label="Entry" value={inr(t.entry)} color={C.accent} />
          <Level label={`Stoploss −${t.riskPct}%`} value={inr(t.stoploss)} color={C.neg} />
          <Level label={`Target 1 +${t.reward1Pct}%`} value={inr(t.target1)} color={C.pos} />
          <Level label={`Target 2 +${t.reward2Pct}%`} value={inr(t.target2)} color={C.pos} />
        </View>
        <Text style={[s.mutedSm, { marginTop: 10 }]}>{t.note}</Text>
      </View>

      <View style={s.panel}>
        <Text style={s.h3}>Last 120 sessions</Text>
        <Spark points={a.chart.map((p) => p.close)} stop={t.stoploss} target={t.target1} />
      </View>

      <View style={s.panel}>
        <Text style={s.h3}>Pros</Text>
        {a.pros.map((p, i) => <Text key={i} style={s.li}><Text style={{ color: C.pos, fontWeight: '700' }}>+  </Text>{p}</Text>)}
      </View>
      <View style={s.panel}>
        <Text style={s.h3}>Cons</Text>
        {a.cons.map((p, i) => <Text key={i} style={s.li}><Text style={{ color: C.neg, fontWeight: '700' }}>−  </Text>{p}</Text>)}
      </View>

      <View style={s.panel}>
        <Text style={s.h3}>All strategies</Text>
        {a.allStrategies.map((x) => (
          <View key={x.id} style={[s.rowBetween, s.tableRow, x.id === st.id && { backgroundColor: C.accent + '14' }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 14 }}>{x.name}{x.id === st.id ? ' ★' : ''}</Text>
              <Text style={s.mutedSm}>{x.trades} trades · avg {pct(x.avgReturnPct)}{x.signalActive ? ' · signal active' : ''}</Text>
            </View>
            <Text style={{ color: winColor(x.winProbability), fontWeight: '700' }}>{x.winProbability}%</Text>
          </View>
        ))}
      </View>

      <Text style={[s.mutedSm, { marginBottom: 30 }]}>
        For education only, not investment advice. Win chance is based on past backtested performance, which does not
        guarantee future results.
      </Text>
    </View>
  );
}

function KV({ rows }) {
  return (
    <View style={{ marginTop: 12, gap: 6 }}>
      {rows.map(([k, v]) => (
        <View key={k} style={s.rowBetween}><Text style={{ color: C.muted }}>{k}</Text><Text style={{ color: C.text, fontWeight: '600' }}>{v}</Text></View>
      ))}
    </View>
  );
}

// Dependency-free mini chart: one thin bar per session, height = close price.
function Spark({ points, stop, target }) {
  const H = 140;
  const min = Math.min(...points, stop), max = Math.max(...points, target);
  const y = (v) => ((v - min) / (max - min || 1)) * H;
  return (
    <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end' }}>
      <View style={[s.hline, { bottom: y(target), borderColor: C.pos }]} />
      <View style={[s.hline, { bottom: y(stop), borderColor: C.neg }]} />
      {points.map((v, i) => (
        <View key={i} style={{ flex: 1, height: Math.max(2, y(v)), backgroundColor: i === points.length - 1 ? C.accent : '#3b4a6b', marginHorizontal: 0.3 }} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  page: { padding: 16, paddingBottom: 40 },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  title: { color: C.text, fontSize: 20, fontWeight: '700' },
  mutedSm: { color: C.muted, fontSize: 12 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  input: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 10, color: C.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  btn: { backgroundColor: C.accent, borderRadius: 10, paddingHorizontal: 16, justifyContent: 'center', paddingVertical: 10, alignItems: 'center' },
  btnText: { color: '#04111d', fontWeight: '700' },
  banner: { backgroundColor: 'rgba(245,158,11,0.12)', borderColor: 'rgba(245,158,11,0.4)', borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12 },
  chips: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel },
  chipActive: { borderColor: C.accent, backgroundColor: C.panel2 },
  error: { color: '#fda4af', backgroundColor: 'rgba(244,63,94,0.12)', padding: 12, borderRadius: 10, marginBottom: 12 },
  panel: { backgroundColor: C.panel, borderColor: C.line, borderWidth: 1, borderRadius: 14, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sym: { color: C.text, fontSize: 17, fontWeight: '700' },
  badge: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, overflow: 'hidden' },
  label: { color: C.muted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.7 },
  strat: { color: C.text, fontWeight: '600', fontSize: 14 },
  levels: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  level: { backgroundColor: C.panel2, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, flexBasis: '48%', flexGrow: 1 },
  levelLabel: { color: C.muted, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.5 },
  levelValue: { color: C.text, fontWeight: '700', fontSize: 15, marginTop: 2 },
  h3: { color: C.muted, fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
  li: { color: C.text, fontSize: 14, backgroundColor: C.panel2, borderRadius: 8, padding: 10, marginBottom: 6 },
  tableRow: { paddingVertical: 8, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: C.line, borderRadius: 6 },
  hline: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderStyle: 'dashed', zIndex: 1 },
});
