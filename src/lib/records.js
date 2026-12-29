import { collection, getDocs, onSnapshot, query, where } from 'firebase/firestore';
import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { db } from './firebase';
import { getAccessScope } from './accessScope';

export function scopedQuery(name, ...constraints) {
  const { email, isAdmin } = getAccessScope();
  if (!email) throw new Error('Workspace access has not been verified.');
  const field = name === 'callLogs' ? 'employeeEmail' : 'assignedTo';
  if (!isAdmin) constraints.unshift(where(field, '==', email));
  return query(collection(db, name), ...constraints);
}

// Share one listener between the current page, notifications and drawer.
// Release records as soon as the last consumer unmounts or changes account.
const streams = new Map();
function key(name) {
  const { email, isAdmin } = getAccessScope();
  return JSON.stringify([email, isAdmin, name]);
}

export async function readRecords(name) {
  return streams.get(key(name))?.snapshot ?? getDocs(scopedQuery(name));
}

function watch(name, callback) {
  const id = key(name);
  let stream = streams.get(id);
  if (!stream) {
    stream = { subscribers: new Set() };
    streams.set(id, stream);
    stream.stop = onSnapshot(scopedQuery(name), { includeMetadataChanges: true }, snapshot => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      stream.snapshot = snapshot;
      stream.subscribers.forEach(fn => fn());
    }, () => {
      stream.snapshot = null;
      stream.failed = true;
      stream.subscribers.forEach(fn => fn());
      toast.error('Live updates stopped. Check your access and reload the page.');
    });
  }
  stream.subscribers.add(callback);
  if (stream.snapshot || stream.failed) callback();
  return () => {
    stream.subscribers.delete(callback);
    if (!stream.subscribers.size) {
      stream.stop();
      streams.delete(id);
    }
  };
}

export function useLiveRecords(names, refresh) {
  const latest = useRef(refresh);
  latest.current = refresh;
  const collections = names.join(',');
  useEffect(() => {
    let timer;
    const list = collections.split(',');
    function schedule() {
      if (!list.every(name => {
        const stream = streams.get(key(name));
        return stream?.snapshot || stream?.failed;
      })) return;
      clearTimeout(timer);
      timer = setTimeout(() => latest.current(), 60);
    }
    const stop = list.map(name => watch(name, schedule));
    return () => {
      clearTimeout(timer);
      stop.forEach(unsubscribe => unsubscribe());
    };
  }, [collections]);
}
