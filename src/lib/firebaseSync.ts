import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from './firebase';
import type { BootstrapResponse } from '../types/app';

function cleanId(raw: string): string {
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return sanitized || 'record';
}

function trunc(raw: string | undefined | null, max: number): string {
  if (!raw) return '';
  return String(raw).slice(0, max);
}

function finiteNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export interface FirestoreAllianceSummary {
  id: string;
  side: 'main_alliance' | 'offshore';
  gameAllianceId: number;
  name: string;
  holderNationId?: number;
  holderNationName?: string;
  memberCount: number;
  bankAccessMode: string;
  cash: number;
  lastSyncAt?: string;
}

export interface FirestoreOverview {
  alliances: FirestoreAllianceSummary[];
  counts: {
    alliances: number;
    members: number;
    transactions: number;
    transferRequests: number;
    supportTickets: number;
    syncLogs: number;
  };
  lastCheckedAt: string;
}

export async function ensureFirebaseUserProfile(fbUser: FirebaseUser): Promise<void> {
  const uid = cleanId(fbUser.uid);
  const pubRef = doc(db, 'users', uid);
  const privRef = doc(db, 'users', uid, 'private', 'info');

  try {
    const pubSnap = await getDoc(pubRef);
    const label = trunc(fbUser.displayName || fbUser.email?.split('@')[0] || 'Alliance User', 80);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        ownerId: fbUser.uid,
        displayLabel: label,
        role: 'member',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, {
        displayLabel: label,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  try {
    const privSnap = await getDoc(privRef);
    const email = trunc(fbUser.email || '', 200);
    const displayName = trunc(fbUser.displayName || '', 120);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        ownerId: fbUser.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(privRef, {
        email,
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/private/info`);
  }
}

export async function syncBankingSnapshotToFirestore(
  fbUser: FirebaseUser,
  data: BootstrapResponse
): Promise<{ syncedCount: number; mainAllianceDocId: string; offshoreDocId: string | null }> {
  const { store, derived } = data;
  const uid = fbUser.uid;
  const mainGameId = Math.max(0, Math.floor(finiteNum(store.alliance.gameAllianceId)));
  const mainAllianceDocId = cleanId(`main_${mainGameId || 'default'}`);
  let syncedCount = 0;

  const mainRef = doc(db, 'alliances', mainAllianceDocId);
  const holdings = store.confirmedBankHoldings;

  try {
    const existing = await getDoc(mainRef);
    const mutableMain = {
      gameAllianceId: mainGameId,
      name: trunc(store.alliance.name || 'Main Alliance', 120),
      abbreviation: trunc(store.alliance.abbreviation || '', 20),
      memberCount: Math.max(0, Math.floor(finiteNum(store.alliance.memberCount || store.nations.length))),
      bankAccessMode:
        store.bankAccessMode === 'alliance_bank' ||
        store.bankAccessMode === 'nation_only' ||
        store.bankAccessMode === 'error'
          ? store.bankAccessMode
          : 'unconfigured',
      cash: finiteNum(holdings.money),
      coal: finiteNum(holdings.coal),
      oil: finiteNum(holdings.oil),
      uranium: finiteNum(holdings.uranium),
      iron: finiteNum(holdings.iron),
      bauxite: finiteNum(holdings.bauxite),
      lead: finiteNum(holdings.lead),
      gasoline: finiteNum(holdings.gasoline),
      munitions: finiteNum(holdings.munitions),
      steel: finiteNum(holdings.steel),
      aluminum: finiteNum(holdings.aluminum),
      food: finiteNum(holdings.food),
      lastSyncAt: trunc(store.lastFullSyncAt || new Date().toISOString(), 64),
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(mainRef, {
        ownerId: uid,
        side: 'main_alliance',
        ...mutableMain,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(mainRef, mutableMain);
    }
    syncedCount += 1;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `alliances/${mainAllianceDocId}`);
  }

  // Sync Offshore Holder alliance document if configured
  let offshoreDocId: string | null = null;
  if (store.offshore && store.offshore.allianceId > 0) {
    const offId = Math.max(1, Math.floor(finiteNum(store.offshore.allianceId)));
    offshoreDocId = cleanId(`offshore_${offId}`);
    const offRef = doc(db, 'alliances', offshoreDocId);
    const offHold = store.offshore.confirmedHoldings;
    try {
      const existing = await getDoc(offRef);
      const mutableOff = {
        gameAllianceId: offId,
        name: trunc(store.offshore.allianceName || `Offshore #${offId}`, 120),
        abbreviation: trunc(store.offshore.abbreviation || '', 20),
        holderNationId: Math.max(0, Math.floor(finiteNum(store.offshore.holderNationId ?? 0))),
        holderNationName: trunc(store.offshore.holderNationName || '', 100),
        memberCount: 1,
        bankAccessMode: store.offshore.bankAccessMode || 'unconfigured',
        cash: finiteNum(offHold?.money),
        coal: finiteNum(offHold?.coal),
        oil: finiteNum(offHold?.oil),
        uranium: finiteNum(offHold?.uranium),
        iron: finiteNum(offHold?.iron),
        bauxite: finiteNum(offHold?.bauxite),
        lead: finiteNum(offHold?.lead),
        gasoline: finiteNum(offHold?.gasoline),
        munitions: finiteNum(offHold?.munitions),
        steel: finiteNum(offHold?.steel),
        aluminum: finiteNum(offHold?.aluminum),
        food: finiteNum(offHold?.food),
        lastSyncAt: trunc(store.offshore.lastSyncAt || new Date().toISOString(), 64),
        updatedAt: serverTimestamp(),
      };
      if (!existing.exists()) {
        await setDoc(offRef, {
          ownerId: uid,
          side: 'offshore',
          ...mutableOff,
          createdAt: serverTimestamp(),
        });
      } else {
        await updateDoc(offRef, mutableOff);
      }
      syncedCount += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `alliances/${offshoreDocId}`);
    }
  }

  // Quota-efficient batched sync for members, transactions, withdrawal requests, and support tickets
  const taxesByNation = new Map<string, number>();
  for (const tr of store.taxRecords) {
    if (tr.nationId) {
      taxesByNation.set(tr.nationId, (taxesByNation.get(tr.nationId) ?? 0) + finiteNum(tr.amounts.money));
    }
  }

  const batch = writeBatch(db);
  const memberSlice = store.nations.slice(0, 15);
  for (const nation of memberSlice) {
    const memberDocId = cleanId(`nat_${nation.gameNationId}`);
    const ref = doc(db, 'alliances', mainAllianceDocId, 'members', memberDocId);
    const snap = await getDoc(ref);
    const acc = store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === nation.id);
    const bal = acc ? derived.accountBalances[acc.id] : null;
    const bracket = store.taxBrackets.find((b) => b.id === nation.taxBracketId);
    const mutableMember = {
      name: trunc(nation.name || `Nation #${nation.gameNationId}`, 120),
      leaderName: trunc(nation.leaderName || '', 120),
      availableMoney: finiteNum(bal?.available.money),
      reservedMoney: finiteNum(bal?.reserved.money),
      totalMoney: finiteNum(bal?.total.money),
      taxesPaidMoney: finiteNum(taxesByNation.get(nation.id) ?? 0),
      bracketName: trunc(bracket?.name || '', 80),
      updatedAt: serverTimestamp(),
    };
    if (!snap.exists()) {
      batch.set(ref, {
        ownerId: uid,
        allianceId: mainAllianceDocId,
        gameNationId: Math.max(1, Math.floor(finiteNum(nation.gameNationId))),
        ...mutableMember,
        createdAt: serverTimestamp(),
      });
    } else {
      batch.update(ref, mutableMember);
    }
    syncedCount += 1;
  }

  // Transactions (append-only: only write missing docs to save writes & respect immutable rule)
  for (const tx of store.transactions.slice(0, 20)) {
    const txDocId = cleanId(tx.id);
    const ref = doc(db, 'alliances', mainAllianceDocId, 'transactions', txDocId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const safeTags = [...tx.autoTags, ...tx.customTags]
        .slice(0, 10)
        .map((t) => trunc(t, 40));
      batch.set(ref, {
        ownerId: uid,
        allianceId: mainAllianceDocId,
        transactionRef: trunc(tx.transactionRef || txDocId, 64),
        category: tx.category,
        status: tx.status,
        senderName: trunc(tx.senderName || 'Unknown', 120),
        receiverName: trunc(tx.receiverName || 'Unknown', 120),
        money: finiteNum(tx.amounts.money),
        gameRecordId: trunc(tx.gameRecordId || '', 64),
        gameTimestamp: trunc(tx.gameTimestamp || '', 64),
        tags: safeTags,
        createdAt: serverTimestamp(),
      });
      syncedCount += 1;
    }
  }

  // Transfer requests (create or update non-terminal)
  for (const reqItem of store.transferRequests.slice(0, 15)) {
    const reqDocId = cleanId(reqItem.id);
    const ref = doc(db, 'alliances', mainAllianceDocId, 'transferRequests', reqDocId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        ownerId: uid,
        allianceId: mainAllianceDocId,
        requestRef: trunc(reqItem.requestRef || reqDocId, 64),
        recipientName: trunc(reqItem.recipientName || 'Member', 120),
        recipientGameId: Math.max(0, Math.floor(finiteNum(reqItem.recipientGameId))),
        money: finiteNum(reqItem.amounts.money),
        status: reqItem.status,
        ...(reqItem.routeStage ? { routeStage: reqItem.routeStage } : {}),
        reason: trunc(reqItem.reason || '', 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    } else {
      const existingStatus = String(snap.data()?.status ?? '');
      if (!['completed', 'rejected', 'cancelled'].includes(existingStatus)) {
        batch.update(ref, {
          status: reqItem.status,
          ...(reqItem.routeStage ? { routeStage: reqItem.routeStage } : {}),
          reason: trunc(reqItem.reason || '', 400),
          updatedAt: serverTimestamp(),
        });
        syncedCount += 1;
      }
    }
  }

  // Support tickets
  for (const tkt of (store.supportTickets ?? []).slice(0, 10)) {
    const tktDocId = cleanId(tkt.id);
    const ref = doc(db, 'alliances', mainAllianceDocId, 'supportTickets', tktDocId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        ownerId: uid,
        allianceId: mainAllianceDocId,
        ticketRef: trunc(tkt.ticketRef || tktDocId, 64),
        nationName: trunc(tkt.nationName || 'Member', 120),
        category: tkt.category,
        subject: trunc(tkt.subject || 'Support request', 160),
        status: tkt.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    } else if (snap.data()?.status !== 'resolved') {
      batch.update(ref, {
        status: tkt.status,
        subject: trunc(tkt.subject || 'Support request', 160),
        updatedAt: serverTimestamp(),
      });
      syncedCount += 1;
    }
  }

  // Sync log entry
  const logId = cleanId(`sync_${Date.now()}`);
  const logRef = doc(db, 'alliances', mainAllianceDocId, 'syncLogs', logId);
  batch.set(logRef, {
    ownerId: uid,
    allianceId: mainAllianceDocId,
    jobType: 'firebase_snapshot',
    status: 'completed',
    importedCount: syncedCount,
    skippedDuplicates: 0,
    note: trunc(
      `Synced ${store.alliance.name}${offshoreDocId ? ` + offshore #${store.offshore?.allianceId}` : ''} (${memberSlice.length} members).`,
      400
    ),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `alliances/${mainAllianceDocId}`);
  }

  return { syncedCount, mainAllianceDocId, offshoreDocId };
}

export async function loadFirestoreOverview(uid: string): Promise<FirestoreOverview> {
  const alliancesRef = collection(db, 'alliances');
  try {
    const snap = await getDocs(query(alliancesRef, where('ownerId', '==', uid), limit(20)));
    const alliances: FirestoreAllianceSummary[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        side: data.side === 'offshore' ? 'offshore' : 'main_alliance',
        gameAllianceId: finiteNum(data.gameAllianceId),
        name: String(data.name || d.id),
        holderNationId: data.holderNationId ? finiteNum(data.holderNationId) : undefined,
        holderNationName: data.holderNationName ? String(data.holderNationName) : undefined,
        memberCount: finiteNum(data.memberCount),
        bankAccessMode: String(data.bankAccessMode || 'unconfigured'),
        cash: finiteNum(data.cash),
        lastSyncAt: data.lastSyncAt ? String(data.lastSyncAt) : undefined,
      };
    });

    const mainAlliance = alliances.find((a) => a.side === 'main_alliance');
    let members = 0;
    let transactions = 0;
    let transferRequests = 0;
    let supportTickets = 0;
    let syncLogs = 0;

    if (mainAlliance) {
      const countScoped = async (sub: string) => {
        const cRef = collection(db, 'alliances', mainAlliance.id, sub);
        const res = await getCountFromServer(query(cRef, where('ownerId', '==', uid)));
        return res.data().count;
      };
      [members, transactions, transferRequests, supportTickets, syncLogs] = await Promise.all([
        countScoped('members'),
        countScoped('transactions'),
        countScoped('transferRequests'),
        countScoped('supportTickets'),
        countScoped('syncLogs'),
      ]);
    }

    return {
      alliances,
      counts: {
        alliances: alliances.length,
        members,
        transactions,
        transferRequests,
        supportTickets,
        syncLogs,
      },
      lastCheckedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'alliances');
  }
}
