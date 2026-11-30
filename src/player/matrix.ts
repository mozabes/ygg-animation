/**
 * 2D affine matrix in the canvas convention:
 *   x' = a*x + c*y + e
 *   y' = b*x + d*y + f
 * Methods post-multiply (this = this * T), exactly like CanvasRenderingContext2D, so a sequence
 * of calls reads the same as the equivalent ctx.translate / rotate / scale calls.
 */
export class Mat2D {
  constructor(
    public a = 1,
    public b = 0,
    public c = 0,
    public d = 1,
    public e = 0,
    public f = 0,
  ) {}

  static identity(): Mat2D {
    return new Mat2D();
  }

  clone(): Mat2D {
    return new Mat2D(this.a, this.b, this.c, this.d, this.e, this.f);
  }

  /** this = this * m */
  multiply(m: Mat2D): this {
    const { a, b, c, d, e, f } = this;
    this.a = a * m.a + c * m.b;
    this.b = b * m.a + d * m.b;
    this.c = a * m.c + c * m.d;
    this.d = b * m.c + d * m.d;
    this.e = a * m.e + c * m.f + e;
    this.f = b * m.e + d * m.f + f;
    return this;
  }

  transform(a: number, b: number, c: number, d: number, e: number, f: number): this {
    return this.multiply(new Mat2D(a, b, c, d, e, f));
  }

  translate(x: number, y: number): this {
    if (x === 0 && y === 0) return this;
    this.e += this.a * x + this.c * y;
    this.f += this.b * x + this.d * y;
    return this;
  }

  scale(x: number, y: number): this {
    if (x === 1 && y === 1) return this;
    this.a *= x;
    this.b *= x;
    this.c *= y;
    this.d *= y;
    return this;
  }

  /** Radians, clockwise on screen (y down), like ctx.rotate. */
  rotate(rad: number): this {
    if (rad === 0) return this;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    return this.transform(cos, sin, -sin, cos, 0, 0);
  }

  /**
   * After Effects skew: shear by `skew` along the axis at `axis` (both radians). Matches
   * lottie-web's skewFromAxis(-skew, axis) in its row-vector matrix.
   */
  skewFromAxis(skew: number, axis: number): this {
    if (skew === 0) return this;
    this.rotate(-axis);
    this.transform(1, 0, Math.tan(-skew), 1, 0, 0);
    this.rotate(axis);
    return this;
  }

  invert(): Mat2D | null {
    const det = this.a * this.d - this.b * this.c;
    if (!det || !Number.isFinite(det)) return null;
    const { a, b, c, d, e, f } = this;
    return new Mat2D(d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det);
  }

  /** product = a * b, without mutating either. */
  static mul(a: Mat2D, b: Mat2D): Mat2D {
    return a.clone().multiply(b);
  }

  apply(x: number, y: number): [number, number] {
    return [this.a * x + this.c * y + this.e, this.b * x + this.d * y + this.f];
  }

  isIdentity(): boolean {
    return this.a === 1 && this.b === 0 && this.c === 0 && this.d === 1 && this.e === 0 && this.f === 0;
  }

  setOn(ctx: { setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void }) {
    ctx.setTransform(this.a, this.b, this.c, this.d, this.e, this.f);
  }
}
