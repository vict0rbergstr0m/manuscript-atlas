/** Binary min-heap of values ordered by numeric key. */
export class Heap {
  private k: number[] = [];
  private v: number[] = [];

  get size() { return this.k.length; }

  push(key: number, val: number) {
    const K = this.k, V = this.v;
    let i = K.length;
    K.push(key); V.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p]; V[i] = V[p]; i = p;
    }
    K[i] = key; V[i] = val;
  }

  pop(): number {
    const K = this.k, V = this.v, top = V[0], lk = K.pop()!, lv = V.pop()!, n = K.length;
    if (n) {
      let i = 0;
      for (;;) {
        let l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        if (r < n && K[r] < K[l]) l = r;
        if (K[l] >= lk) break;
        K[i] = K[l]; V[i] = V[l]; i = l;
      }
      K[i] = lk; V[i] = lv;
    }
    return top;
  }
}
