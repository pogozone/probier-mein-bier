export const limits = {
  appearance: 5,
  aroma: 10,
  flavor: 20,
  mouthfeel: 5,
  overall: 10,
};
type Metric = keyof typeof limits;
export type Scores = Record<Metric, number>;
export type Review = Scores & {
  id: string;
  beerId: string;
  requestId: string;
  reviewerId: string;
  total: number;
  notes: Record<string, string>;
  createdAt: string;
};
export function sensory(rows: Review[], viewer: string) {
  if (!rows.length) return null;
  const own = rows.find((r) => r.reviewerId === viewer);
  const metrics = (Object.keys(limits) as Metric[]).map((key) => {
    const values = rows.map((row) => row[key]);
    const mean = values.reduce((a, b) => a + b, 0) / rows.length;
    const deviation = Math.sqrt(
      values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / rows.length,
    );
    const sorted = [...values].sort((a,b) => a-b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const distribution = Array.from({length: limits[key] + 1}, (_, score) => ({ score, count: values.filter(v => v === score).length }));
    return {
      median, distribution,
      key,
      max: limits[key],
      mean,
      deviation: rows.length > 1 ? deviation : null,
      own: own?.[key] ?? null,
    };
  });
  return { count: rows.length, metrics };
}
