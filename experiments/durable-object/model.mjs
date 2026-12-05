import console from 'node:console';

// Steady 30-day estimates. USD, pre-credit, before provider fees and taxes.
const month = 30 * 86_400;
const million = 1e6;
const max = value => Math.max(value, 0);
const fixedFly = 3.69 + 0.15;
const fixedGoogle = month * (0.00000027 + 0.5 * 0.00000193);
const prices = viewers => {
  const aircraft = viewers * month / 5;
  const weather = viewers * month / 300;
  const transit = 0.1 * viewers * month / 30;
  const requests = aircraft + weather + transit;
  const bytes = aircraft * 4000 + weather * 500 + transit * 700;
  // Background weather always runs. Treat aircraft and transit as continuously active
  // whenever nonzero because averages alone do not determine the demand duty cycle.
  const polls = month / 300 + (viewers ? month / 5 + month / 30 : 0);
  const firestore = max(polls / 30 - 20_000) * 30 / 100_000 * 0.09;
  const gib = bytes / (2 ** 30);
  const googleEgress = 0.12 * max(Math.min(1024, gib) - 1) + 0.11 * max(gib - 1024);
  const flyEgress = bytes / 1e9 * 0.02;
  const front = 0.30 * max(requests / million - 10) + 0.02 * max((requests * 0.5) / million - 30);
  const objects = 0.15 * max((requests + polls) / million - 1);
  const duration = (0.35 * polls + 0.001 * requests) * 0.125;
  const sockets = viewers * month / 900;
  const heartbeats = viewers * month / 60 / 20;
  const socketObjects = 0.15 * max((sockets + heartbeats + polls) / million - 1);
  const freeHttp = (requests + polls) / 30 <= 100_000 && requests / 30 <= 100_000;
  const freeWs = (sockets + heartbeats + polls) / 30 <= 100_000 && sockets / 30 <= 100_000;
  return {
    viewers, requestsM: requests / million, GB: bytes / 1e9, GiB: gib, polls,
    cloudflareHttpPaid: 5 + front + objects, cfWorkerOverage: front, cfDOOverage: objects, cfDurationGBs: duration,
    cfHttpFreeRequestEligible: freeHttp, cfSocketPaid: 5 + socketObjects, cfSocketFreeRequestEligible: freeWs,
    flyEgress, fly: fixedFly + flyEgress, flyWithPaidEdge: fixedFly + flyEgress + 5 + front,
    googleEgress, firestore, google: fixedGoogle + firestore + googleEgress,
  };
};
console.table([0, 1, 10, 100, 1000].map(viewers => Object.fromEntries(
  Object.entries(prices(viewers)).map(([key, value]) => [key, typeof value === 'number' ? Number(value.toFixed(3)) : value]),
)));
