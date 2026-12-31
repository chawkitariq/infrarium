/** The icon of the app: a place seen from above, with what lives there and what moves. */
export function icon(): string {
  const c = document.createElement("canvas"), g = c.getContext("2d")!;
  c.width = c.height = 256;
  const shape = (color: string, ...p: number[]) => { g.fillStyle = color; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i]!, p[i + 1]!); g.closePath(); g.fill(); };
  g.fillStyle = "#f5f4ed"; g.beginPath(); g.roundRect(8, 8, 240, 240, 52); g.fill();
  shape("#cbc6b6", 34, 150, 128, 200, 222, 150, 222, 164, 128, 214, 34, 164);
  shape("#ffffff", 34, 150, 128, 100, 222, 150, 128, 200);
  shape("#3d3d3a", 88, 82, 128, 103, 128, 166, 88, 145); shape("#73726c", 168, 82, 128, 103, 128, 166, 168, 145); shape("#faf9f5", 88, 82, 128, 61, 168, 82, 128, 103);
  g.fillStyle = "#d97757";
  for (const [x, y] of [[62, 150], [80, 160], [98, 170]] as const) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); }
  return c.toDataURL("image/png");
}
