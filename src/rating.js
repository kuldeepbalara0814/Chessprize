// Glicko-2 rating update (single opponent per update), per Glickman's paper.
const SCALE = 173.7178;
const TAU = 0.5;
const EPS = 0.000001;
const MIN_RD = 30;
const MAX_RD = 350;

export const DEFAULT_RATING = { rating: 1200, rd: 350, vol: 0.06 };

function g(phi) {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectedScore(mu, muJ, phiJ) {
  const d = Math.max(-30, Math.min(30, g(phiJ) * (mu - muJ)));
  const e = 1 / (1 + Math.exp(-d));
  return Math.min(1 - 1e-6, Math.max(1e-6, e));
}

function newVolatility(phi, v, delta, sigma) {
  const a = Math.log(sigma * sigma);
  const f = (x) => {
    const ex = Math.exp(x);
    const denom = 2 * Math.pow(phi * phi + v + ex, 2);
    return (ex * (delta * delta - phi * phi - v - ex)) / denom - (x - a) / (TAU * TAU);
  };
  let A = a;
  let B;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0 && k < 100) k += 1;
    B = a - k * TAU;
  }
  let fA = f(A);
  let fB = f(B);
  for (let i = 0; i < 60 && Math.abs(B - A) > EPS; i += 1) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  return Math.exp(A / 2);
}

function updateOne(mu, phi, gJ, E, score, sigma) {
  const v = 1 / (gJ * gJ * E * (1 - E));
  const delta = v * gJ * (score - E);
  const sigmaPrime = newVolatility(phi, v, delta, sigma);
  const phiStar = Math.sqrt(phi * phi + sigmaPrime * sigmaPrime);
  const phiPrime = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muPrime = mu + phiPrime * phiPrime * gJ * (score - E);
  const rating = Math.round((muPrime * SCALE + 1500) * 100) / 100;
  const rd = Math.round(Math.min(MAX_RD, Math.max(MIN_RD, phiPrime * SCALE)) * 100) / 100;
  const vol = Math.round(sigmaPrime * 10000) / 10000;
  return { rating, rd, vol };
}

// scoreA: 1 = A wins, 0.5 = draw, 0 = A loses.
export function updateRatings(pA, pB, scoreA) {
  const muA = (pA.rating - 1500) / SCALE;
  const phiA = pA.rd / SCALE;
  const muB = (pB.rating - 1500) / SCALE;
  const phiB = pB.rd / SCALE;
  const gA = g(phiA);
  const gB = g(phiB);
  const EA = expectedScore(muA, muB, phiB);
  const EB = expectedScore(muB, muA, phiA);
  const nextA = updateOne(muA, phiA, gB, EA, scoreA, pA.vol || 0.06);
  const nextB = updateOne(muB, phiB, gA, EB, 1 - scoreA, pB.vol || 0.06);
  return [nextA, nextB];
}

export function expectedScoreFor(rYou, rOpp) {
  return expectedScore((rYou - 1500) / SCALE, (rOpp - 1500) / SCALE, 350 / SCALE);
}
