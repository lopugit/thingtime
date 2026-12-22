import React, { createContext } from 'react';
import { Subject } from 'rxjs';
import { desktopBundleSafety } from '~/utils/desktopBundleSafety';
import { getElectronAutoUpdateEnabled } from '~/utils/electronBridge';
import { thingtimeDefaults, thingtimeMinimumValues, thingtimeNewData, thingtimeOverwriteAll } from './Thingtime/ThingtimeDefaults';
import { sanitise } from '../functions/sanitise';
import { smarts } from '../smarts';
import { useThingtimeLine } from '~/hooks/useThingtimeMachine';
import type { PathArray, TimelineEvent } from '~/hooks/useThingtimeMachine';
import localforage from 'localforage';
import type { ThingtimeStorage } from '../local-workspace/editorTree';
import { safeJoin } from '~/utils';
import { createLatestRevisionAutosave } from './latestRevisionAutosave';
import type { LatestRevisionAutosaveCoordinator } from './latestRevisionAutosave';
import { flushThingtimeSnapshot } from './flushThingtimeSnapshot';
import { drainThingtimeMutationQueue } from './thingtimeMutationQueue';
import { createThingtimeSyncChannel } from './thingtimeSyncChannel';
import type { ThingtimeSyncChannel, ThingtimeSyncPath } from './thingtimeSyncChannel';
export interface ThingtimeTypes {
	thingtime: any;
	set: any;
	setThingtime: any;
	flushThingtimePersistence?: (signal?: AbortSignal) => Promise<void>;
	canPersistThingtime?: boolean;
	getThingtime: any;
	thingtimeRef: any;
	loading: boolean;
	flushPersistence?: () => Promise<void>;
	paths: string[];
	events: Subject<any>;
}

export interface EverythingTypes {
	Everything: ThingtimeTypes;
}

export const ThingtimeContext = createContext<EverythingTypes | null>(null);

// wrap flatted parse and stringify with a function reviver and replacer

// Only strings the replacer itself wrote via toISOString() may revive as Dates.
// V8's Date.parse accepts everyday strings ("Post 1", "2024", "5 April"), so a
// lenient check silently rewrote user data as ISO strings after one
// save/reload cycle.
const LEGACY_ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const reviver = (key: string, value: any) => {
	// current scheme: Dates persist tagged, mirroring ttype:'function'
	if (value?.ttype === 'date') {
		const revived = new Date(value.iso);
		if (!isNaN(revived.getTime())) {
			return revived;
		}
		return typeof value.iso === 'string' ? value.iso : value;
	}

	// legacy scheme: untagged toISOString() output from the previous replacer
	if (typeof value === 'string' && LEGACY_ISO_DATE_PATTERN.test(value) && !isNaN(Date.parse(value))) {
		return new Date(value);
	}

	// if value is a function, return it as a function
	if (value?.ttype === 'function') {
		try {
			const func = eval(value.code);
			if (typeof func === 'function') {
				if (value?.ttScope && typeof value.ttScope === 'object') {
					func.ttScope = value.ttScope;
				}

				// if the scope has keys
				// re-eval the function with these keyed values in a fake function scope
				if (Object.keys(func.ttScope || {}).length > 0) {
					const scopeKeys = Object.keys(func.ttScope);
					const newEval = `function scoper() {
						${scopeKeys.map((key) => `const ${key} = this.ttScope.${key};`).join('\n')}
						return ${value.code}
					}`;
					const scopedFunc = eval(newEval);
					scopedFunc.ttScope = func.ttScope;
					return scopedFunc;
				}

				return func;
			}
		} catch (err) {
			console.error('There was an error evaluating the function code:', err);
		}
		return function () {
			console.warn('Function could not be revived:', value.code);
		};
	}

	return value;
};

const replacer = function (this: any, key: string, value: any) {
	// JSON.stringify runs Date.prototype.toJSON before the replacer, so `value`
	// is already an ISO string here — the original Date only survives on the
	// holder. Persist it tagged (mirroring ttype:'function') so revival never
	// has to guess whether a string is a Date.
	const original = this?.[key];
	if (original instanceof Date && !isNaN(original.getTime())) {
		return {
			ttype: 'date',
			iso: original.toISOString()
		};
	}

	// if value is a function, return it as an object with ttype and code properties
	if (typeof value === 'function') {
		return {
			ttype: 'function',
			code: value.toString(),
			ttScope: value?.ttScope || {}
		};
	}

	return value;
};

const parse = (text: string): any => {
	try {
		return parseAux(text, reviver);
	} catch (err) {
		console.error('There was an error parsing the thingtime data:', err);
		return null;
	}
};

const stringify = (data: any): string => {
	try {
		return stringifyAux(data, replacer);
	} catch (err) {
		console.error('There was an error stringifying the thingtime data:', err);
		return '';
	}
};

try {
	window.smarts = smarts;
	window.flatted = {
		parse,
		stringify
	};
} catch (err) {
	// nothing
}

export const ThingtimeProvider = (props: any): React.JSX.Element => {
	const storageKey = props?.storageKey || 'thingtime';
	const persistLocal = props?.persistLocal !== false;
	const exposeGlobals = props?.exposeGlobals !== false;
	const storage: ThingtimeStorage = props.storage || localforage;
	const storageRef = React.useRef(storage); storageRef.current = storage;
	const storageError = React.useRef(props.onStorageError); storageError.current = props.onStorageError;

	const [_Everything, setEverything] = React.useState<ThingtimeTypes>({
		thingtime: null,
		set: null,
		setThingtime: null,
		getThingtime: null,
		thingtimeRef: null,
		paths: null,
		loading: null,
		events: null
	});

	const EverythingRef = React.useRef(_Everything);
	const Everything: ThingtimeTypes = EverythingRef?.current;

	// TODO: work out why we are doing thingtimeRef and thingtimeRef ...... ? 😂
	const [thingtimeState, setThingtimeState] = React.useState({
		tt: null,
		thingtime: null,
		set: () => console.log('Please wait for Thingtime to load'),
		get: () => console.log('Please wait for Thingtime to load')
	});

	const thingtimeRef = React.useRef(thingtimeState);
	const hydrationResolvedRef = React.useRef(false);
	const persistenceReadyRef = React.useRef(false);
	const providerActiveRef = React.useRef(true);
	React.useEffect(() => { providerActiveRef.current = true; return () => { providerActiveRef.current = false; }; }, []);
	const persistenceRevisionRef = React.useRef(0);
	// The autosave coordinator is created once, so it reads the storage key
	// through a ref instead of closing over the first render's prop value.
	const storageKeyRef = React.useRef(storageKey);
	storageKeyRef.current = storageKey;
	const persistenceRef = React.useRef<LatestRevisionAutosaveCoordinator<any> | null>(null);
	if (!persistenceRef.current) {
		persistenceRef.current = createLatestRevisionAutosave<any, string>({
			debounceMs: 350,
			maxWaitMs: 2_000,
			serialize: (value) => {
				const serialized = stringifyThingtimeForStorage(value);
				if (!serialized) throw new Error('Thingtime autosave could not serialize the current value');
				return serialized;
			},
			write: async (serialized) => {
				await storageRef.current.setItem(storageKeyRef.current, serialized);
				storageError.current?.(null);
			},
			onError: (error, context) => {
				console.error(`[tt] Thingtime autosave ${context.phase} failed at revision ${context.revision}`, error);
				storageError.current?.(error);
			}
		});
	}

	const [loading, setLoading] = React.useState(true);

	const [events] = React.useState(() => new Subject());

	// Cross-tab sync (TODO/claude-todo/07): identify this tab so broadcasts can
	// be ignored by their sender, and hold the channel + latest setThingtime in
	// refs so the channel effect never has to re-subscribe.
	const syncTabIdRef = React.useRef<string | null>(null);
	if (!syncTabIdRef.current) {
		syncTabIdRef.current =
			typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
				? crypto.randomUUID()
				: `tt-tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
	}
	const syncChannelRef = React.useRef<ThingtimeSyncChannel | null>(null);
	const setThingtimeSyncRef = React.useRef<((path: ThingtimeSyncPath, value: any) => void) | null>(null);

	const undoRedo = useThingtimeLine(Everything);

	React.useEffect(() => {
		if (!exposeGlobals) return;

		try {
			window.smarts = smarts;
			window.flatted = { parse: parseThingtime, stringify: stringifyThingtime };
		} catch {
			// Global tools are best-effort outside a browser.
		}
	}, [exposeGlobals]);

	const setThingtimeObjectWrapper = React.useCallback((newThingtimeArg) => {
		const newThingtime = {
			...newThingtimeArg
		};

		newThingtime.tt = newThingtime;
		newThingtime.thingtime = newThingtime;

		// Keep queued mutations on the latest committed working snapshot even
		// before React has rendered the state update.
		thingtimeRef.current = newThingtime;
		setThingtimeState(newThingtime);
		return newThingtime;
	}, []);

	const restoreThingtime = React.useCallback(
		(nextThingtime) => {
			const newThingtime = smarts.merge({ ...(nextThingtime || {}) }, thingtimeDefaults);

			if (!newThingtime.Content) {
				newThingtime.Content = thingtimeDefaults.Content;
			}

			return setThingtimeObjectWrapper(newThingtime);
		},
		[setThingtimeObjectWrapper]
	);

	type SetThingtimeOptions = {
		ignoreUndoRedo?: boolean;
		namespace?: string;
		// Applied from another tab's broadcast — never re-published (no echo
		// loops) and never entered into this tab's undo/redo timeline.
		fromRemote?: boolean;
	};

	interface SetThingtimeProps {
		(path: PathArray, value: any, options?: SetThingtimeOptions): void;
	}

	interface ApplyThingtimeUpdateProps {
		(currentThingtime: any, path: PathArray, value: any, options: SetThingtimeOptions | undefined, timestamp: number): any;
	}

	type PendingThingtimeUpdate = {
		path: PathArray;
		value: any;
		options?: SetThingtimeOptions;
		timestamp: number;
	};

	// Keep the mutation queue outside React state. A keystroke should schedule
	// one batched microtask, not render once to enqueue and again to dequeue.
	const setThingtimeQueueRef = React.useRef<PendingThingtimeUpdate[]>([]);
	const setThingtimeFlushScheduledRef = React.useRef(false);
	const applyThingtimeUpdateRef = React.useRef<ApplyThingtimeUpdateProps | null>(null);

	const applyThingtimeUpdate = React.useCallback<ApplyThingtimeUpdateProps>(
		(
			currentThingtime,
			path,
			value,
			options = {
				ignoreUndoRedo: false,
				namespace: 'default'
			},
			timestamp
		) => {
			const { ignoreUndoRedo, namespace } = options;

			// is this a security concern do we need to sanitise the object reference?
			// if path is thingtime or tt, we can set the whole thingtime object ??? 🤔

			// TODO: make this a lot safer
			if (['thingtime', 'tt']?.includes(safeJoin(path))) {
				if (value) {
					console.warn('[tt] Replacing the complete Thingtime object at path', path);
					const replacement = { ...value };
					// A following update in the same microtask still needs the current
					// stable API methods before React has decorated the replacement.
					if (!replacement.set && currentThingtime?.set) replacement.set = currentThingtime.set;
					if (!replacement.get && currentThingtime?.get) replacement.get = currentThingtime.get;
					replacement.tt = replacement;
					replacement.thingtime = replacement;
					return replacement;
				}
			}

			const newThingtime: any = currentThingtime || {};

			const paths = path instanceof Array ? path : smarts.parsePropertyPath(path);

			// find first parent where a path is undefined
			// paths is array of path parts such as ["path1", "path2", "path3"]
			// we want to create a new reference at the first object which has an undefined part of the path
			// and is an object itself
			// so that react will detect the change and re-render
			// "path1" = { ...thingtime["path1"] } if path1.path2 undefined
			// "path1.path2" = { ...thingtime["path1"]["path2"] } if path1.path2.path3 undefined
			// "path1.path2.path3" = { ...thingtime["path1"]["path2"]["path3"] }
			// etc
			let done = false;
			paths.forEach((pathPart, index) => {
				if (!done) {
					const pathParts = paths.slice(0, index + 1);
					const tmpPath = pathParts.join('.');
					const parentPath = pathParts.slice(0, -1).join('.');

					const valAtPath = smarts.getsmart(newThingtime, tmpPath);

					if (parentPath) {
						if (typeof valAtPath !== 'object' || valAtPath === null) {
							const parentVal = smarts.getsmart(newThingtime, parentPath);
							if (typeof parentVal === 'object') {
								const newParent = Array.isArray(parentVal) ? [...parentVal] : { ...parentVal };
								smarts.setsmart(newThingtime, parentPath, newParent);
							}

							done = true;
						}
					}
				}
			});

			if (!ignoreUndoRedo) {
				// store undo/redo history
				const event: TimelineEvent = {
					path: path,
					value: value,
					namespace: namespace,
					fromValue: smarts.getsmart(currentThingtime, path),
					timestamp
				};
				undoRedo.current.addTimelineEvent(newThingtime, event);
			}

			// TODO: make thingtime settable
			newThingtime.thingtime = newThingtime;
			newThingtime.tt = newThingtime;

			smarts.setsmart(newThingtime, path, value);
			return newThingtime;
		},
		[undoRedo]
	);
	applyThingtimeUpdateRef.current = applyThingtimeUpdate;

	const flushSetThingtimeQueue = React.useCallback(() => {
		if (!hydrationResolvedRef.current) {
			setThingtimeFlushScheduledRef.current = false;
			return;
		}

		const queue = setThingtimeQueueRef.current;
		const result = drainThingtimeMutationQueue(
			thingtimeRef.current,
			queue,
			(workingThingtime, nextThingtime) => {
				const applyUpdate = applyThingtimeUpdateRef.current;
				if (!applyUpdate) return workingThingtime;

				const nextState = applyUpdate(workingThingtime, nextThingtime.path, nextThingtime.value, nextThingtime.options, nextThingtime.timestamp);

				// Publish only after this update applied successfully. Remote writes use
				// the same queue but never echo back onto the channel, and tab-local
				// view chrome is persisted without ever actuating another tab.
				//
				// Contained in its own try: this callback's RETURN VALUE is the new
				// state, and drainThingtimeMutationQueue drops an update whose apply
				// throws. Letting a transport failure escape here would therefore
				// discard a write that already applied — the user's own edit would
				// vanish because a peer-facing broadcast failed. Sync is best-effort;
				// the local write is not.
				if (shouldPublishAppliedWrite(nextThingtime.options)) {
					try {
						syncChannelRef.current?.publish(nextThingtime.path as ThingtimeSyncPath, nextThingtime.value);
					} catch (error) {
						console.error('[tt] Failed to broadcast an applied Thingtime write', error);
					}
				}

        if (nextThingtime.options?.namespace === 'user' && !nextThingtime.options?.fromRemote) {
          const parts = Array.isArray(nextThingtime.path) ? [...nextThingtime.path] : smarts.parsePropertyPath(nextThingtime.path);
          while (parts[0] === 'tt' || parts[0] === 'thingtime') parts.shift();
          if (parts.length) events.next({ type: 'draft-edit', path: [parts[0]], value: nextState[parts[0]] });
        }
				return nextState;
			},
			(error) => console.error('[tt] There was an error applying a queued Thingtime update', error)
		);
		setThingtimeFlushScheduledRef.current = false;
		if (result.applied) setThingtimeObjectWrapper(result.state);
	}, [setThingtimeObjectWrapper, events]);

	const setThingtime = React.useCallback<SetThingtimeProps>(
		(
			path,
			value,
			options: SetThingtimeOptions = {
				ignoreUndoRedo: false,
				namespace: 'default'
			}
		) => {
			desktopBundleSafety.changed();
			setThingtimeQueueRef.current.push({ path, value, options, timestamp: Date.now() });
			// Broadcast local writes so other same-origin tabs converge instead of
			// clobbering each other on their next full-tree persist. Remote-applied
			// writes are never re-published.
			if (!options?.fromRemote) {
				syncChannelRef.current?.publish(path as ThingtimeSyncPath, value);
			}
			if (setThingtimeFlushScheduledRef.current) return;
			setThingtimeFlushScheduledRef.current = true;
			queueMicrotask(flushSetThingtimeQueue);
		},
		[flushSetThingtimeQueue]
	);

	const flushPersistence = React.useCallback(async () => {
		if (!persistLocal || !persistenceReadyRef.current) throw new Error('The editor is not ready to save on this device.');
		flushSetThingtimeQueue();
		persistenceRevisionRef.current += 1;
		persistenceRef.current?.schedule(thingtimeRef.current, persistenceRevisionRef.current);
		await persistenceRef.current?.flush();
	}, [flushSetThingtimeQueue, persistLocal]);
 const flushThingtimePersistence = React.useCallback(async (signal?: AbortSignal) => {
  const expectedStorageKey = storageKey;
  const assertCurrent = () => {
   signal?.throwIfAborted();
   if (!providerActiveRef.current || storageKeyRef.current !== expectedStorageKey) throw new Error('The active account changed before preferences finished saving.');
   if (!persistLocal || loading || !persistenceReadyRef.current) throw new Error('Local preferences are not ready to save.');
  };
  await flushThingtimeSnapshot({
   assertCurrent, drain: flushSetThingtimeQueue, read: () => thingtimeRef.current,
   schedule: value => {
    const revision = ++persistenceRevisionRef.current;
    if (!persistenceRef.current?.schedule(value, revision)) throw new Error('Local preferences could not be scheduled for saving.');
   },
   flush: async () => { await persistenceRef.current?.flush(); }
  });
 }, [storageKey, persistLocal, loading, flushSetThingtimeQueue]);

 React.useLayoutEffect(() => {
  if (!persistLocal) return;
  return desktopBundleSafety.register({ kind: 'persistence',
   ready: () => providerActiveRef.current && !loading && persistenceReadyRef.current && storageKeyRef.current === storageKey,
   automaticUpdates: sessionHash => getElectronAutoUpdateEnabled(thingtimeRef.current, sessionHash),
   checkpoint: async signal => {
    await flushThingtimePersistence(signal);
    const revision = persistenceRevisionRef.current, snapshot = thingtimeRef.current, storage = storageRef.current;
    return () => !signal.aborted && providerActiveRef.current && storageKeyRef.current === storageKey &&
      storageRef.current === storage && persistenceRevisionRef.current === revision && thingtimeRef.current === snapshot &&
      setThingtimeQueueRef.current.length === 0 && persistenceRef.current?.getState().dirty === false;
   }
  });
 }, [persistLocal, loading, storageKey, flushThingtimePersistence]);

	const getThingtime = React.useCallback(
		(...args) => {
			const rawPath = args[0];
			const path = rawPath;

			if (!path) {
				return thingtimeState;
			}

			// do we need to sanitise?
			// const path = sanitise(rawPath)
			return smarts.getsmart(thingtimeState, path);
		},
		[thingtimeState]
	);

	const populatePaths = React.useCallback((obj, path, paths, seen = []) => {
		try {
			Object.keys(obj).forEach((key) => {
				const val = obj[key];
				const newPath = path ? `${path}${path ? '.' : ''}${key}` : key;
				if (typeof val === 'object') {
					paths.push(newPath);
					if (!seen?.includes(val)) {
						seen.push(val);
						populatePaths(val, newPath, paths, seen);
					}
				} else {
					paths.push(newPath);
				}
			});
		} catch {
			// nothing
		}
	}, []);

	const paths = React.useMemo(() => {
		// const paths = ["tt", "thingtime", "."]
		const paths = [];

		// populatePaths(thingtime, commandPath)
		populatePaths(thingtimeState, '', paths);

		return paths;
	}, [populatePaths, thingtimeState]);

	// get thingtime from localstorage
	React.useEffect(() => {
		let cancelled = false;
		let retryTimer: ReturnType<typeof setTimeout> | undefined;
		let retryAttempt = 0;
		setLoading(true);

		const hydrate = async () => {
			try {
				const localStorageThingtime = persistLocal ? await storage.getItem(storageKey) : null;
        // The anonymous device tree remains in its own namespace. Login must
        // never silently claim it for an account; explicit transfer is separate.
				if (cancelled) return;

				if (localStorageThingtime) {
					const parseResult =
						typeof localStorageThingtime === 'string'
							? parseThingtimeWithDiagnostics(localStorageThingtime)
							: { value: localStorageThingtime, repaired: false, removedFunctionCount: 0 };
					const parsed = parseResult.value;

					if (parsed) {
						const localIsUptoDateVersion = !parsed.version || parsed.version >= thingtimeMinimumValues.version;
						let newThingtime = smarts.merge(thingtimeMinimumValues, thingtimeDefaults);

						if (localIsUptoDateVersion) {
							newThingtime = smarts.merge(parsed, newThingtime);
						} else {
							// Should this be
							// thingtimeNewData, parsed
							// or
							// parsed, thingtimeNewData

							const withVersionUpdates = smarts.merge(thingtimeNewData, parsed);
							newThingtime = smarts.merge(thingtimeMinimumValues, withVersionUpdates);
						}

						newThingtime = smarts.merge(newThingtime, thingtimeOverwriteAll, {
							overwriteAll: true
						});

						const restoredThingtime = restoreThingtime(newThingtime);

						// Older blobs can contain function tags or root set/get closures.
						// Commit the inert repair before exposing the hydrated UI so this
						// first load is also the last load that sees executable-looking data.
						if (parseResult.repaired || hasPersistedThingtimeRuntimeMethods(parsed)) {
							const repairedSerialized = stringifyThingtimeForStorage(restoredThingtime);
							if (!repairedSerialized) throw new Error('Repaired Thingtime value could not be serialized');
							// Repair the blob this provider actually read. Writing the literal
							// default key here would overwrite another provider's tree and
							// leave this one unrepaired, so it would repair again every load.
							await storage.setItem(storageKey, repairedSerialized);
							if (cancelled) return;
						}
					} else {
						throw new Error('Stored Thingtime value could not be parsed');
					}
				} else {
					restoreThingtime(thingtimeDefaults);
				}

				persistenceReadyRef.current = true;
				storageError.current?.(null);
			} catch (err) {
				if (cancelled) return;
				console.error('There was an error getting thingtime from localStorage', err);
				storageError.current?.(err);
				retryAttempt += 1;
				const retryDelay = Math.min(250 * 2 ** (retryAttempt - 1), 5_000);
				// Do not expose an apparently editable but permanently non-persistent
				// placeholder. Keep hydration pending and retry without overwriting the
				// unread stored value; edits attempted meanwhile remain queued in order.
				retryTimer = setTimeout(() => void hydrate(), retryDelay);
				return;
			}

			if (cancelled) return;
			hydrationResolvedRef.current = true;
			setLoading(false);
			// Inputs fired during hydration were held in order. Apply them on top of
			// the restored root rather than letting a late load overwrite the edit.
			if (setThingtimeQueueRef.current.length > 0) queueMicrotask(flushSetThingtimeQueue);
		};

		void hydrate();

		return () => {
			cancelled = true;
			clearTimeout(retryTimer);
		};
	}, [flushSetThingtimeQueue, persistLocal, restoreThingtime, storageKey, storage, props.accountId]);

	// thingtime change listener
	React.useEffect(() => {
		if (exposeGlobals) {
			try {
				window.setThingtime = setThingtime;
				window.getThingtime = getThingtime;
				window.thingtime = thingtimeState;
				window.tt = thingtimeState;
				window.events = events;
			} catch {
				// Global state is best-effort outside a browser.
			}
		}

		// Never persist the temporary pre-hydration value. In development React
		// replays effects, so a one-shot "skip the first effect" flag can otherwise
		// schedule that placeholder state before LocalForage finishes loading.
		// Embedded mounts opt out of local persistence entirely (persistLocal).
		if (persistLocal && !loading && persistenceReadyRef.current) {
			persistenceRevisionRef.current += 1;
			persistenceRef.current?.schedule(thingtimeState, persistenceRevisionRef.current);
		}

		thingtimeRef.current = thingtimeState;

		// not sure why this used to have @undoRedoEventKeyShortcutEventListener here.. ?
	}, [setThingtime, events, exposeGlobals, getThingtime, loading, persistLocal, thingtimeState, setThingtimeObjectWrapper]);

	// Keep the sync channel pointed at the current setThingtime without ever
	// recreating the channel itself.
	setThingtimeSyncRef.current = (path, value) => {
		// Remote writes ride the normal queue (so pre-hydration messages are held
		// in order) but skip this tab's undo timeline — undo stays per-tab.
		setThingtime(path, value, { ignoreUndoRedo: true, fromRemote: true });
	};

	React.useEffect(() => {
		if (!persistLocal) return;
		const channel = createThingtimeSyncChannel({
			channelName: storageKey,
			tabId: syncTabIdRef.current as string,
			onRemoteWrite: (path, value) => setThingtimeSyncRef.current?.(path, value)
		});
		syncChannelRef.current = channel;
		return () => {
			syncChannelRef.current = null;
			channel?.close();
		};
	}, [storageKey, persistLocal]);

	// Keep the sync channel pointed at the current setThingtime without ever
	// recreating the channel itself.
	setThingtimeSyncRef.current = (path, value) => {
		// Remote writes ride the normal queue (so pre-hydration messages are held
		// in order) but skip this tab's undo timeline — undo stays per-tab.
		setThingtime(path, value, { ignoreUndoRedo: true, fromRemote: true });
	};

	React.useEffect(() => {
		const channel = createThingtimeSyncChannel({
			tabId: syncTabIdRef.current as string,
			serialize: stringify,
			parse,
			onRemoteWrite: (path, value) => setThingtimeSyncRef.current?.(path, value)
		});
		syncChannelRef.current = channel;
		return () => {
			syncChannelRef.current = null;
			channel?.close();
		};
	}, []);

	React.useEffect(() => {
		const persistence = persistenceRef.current;
		const flushPersistence = () => {
			void persistence?.flush().catch(() => {
				// The coordinator retains dirty state and already reports the error.
			});
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === 'hidden') flushPersistence();
		};

		document.addEventListener('visibilitychange', onVisibilityChange);
		window.addEventListener('pagehide', flushPersistence);
		return () => {
			document.removeEventListener('visibilitychange', onVisibilityChange);
			window.removeEventListener('pagehide', flushPersistence);
			// React Strict Mode replays effect cleanup/setup without remounting refs.
			// Flush here, but keep the coordinator live for the replayed setup.
			if (persistence) void persistence.flush().catch(() => {});
		};
	}, []);

	if (thingtimeState) {
		// @ts-expect-error property get/set does not exist or something?
		thingtimeState.set = setThingtime;
		thingtimeState.get = getThingtime;
	}

	// watch all the exported values and reset on Everything if they change
	React.useEffect(() => {
		const newEverything = {
			thingtime: thingtimeState,
			setThingtime: setThingtime,
			flushThingtimePersistence,
			canPersistThingtime: persistLocal && !loading && persistenceReadyRef.current,
			getThingtime: getThingtime,
			thingtimeRef: thingtimeRef,
			paths: paths,
			loading: loading,
			flushPersistence,
			events: events
		};

		// ⚠️ ORDER OF THESE OPERATIONS IS IMPORTANT ⚠️
		// 1
		Object.assign(EverythingRef.current, newEverything); // 1

		// ⚠️ ORDER OF THESE OPERATIONS IS IMPORTANT ⚠️
		// 2
		setEverything(EverythingRef.current); // 2
	}, [thingtimeState, setThingtime, flushThingtimePersistence, getThingtime, thingtimeRef, paths, loading, events, persistLocal, flushPersistence]);

	Object.assign(Everything, {
		thingtime: thingtimeState,
		setThingtime: setThingtime,
			flushThingtimePersistence,
			canPersistThingtime: persistLocal && !loading && persistenceReadyRef.current,
		getThingtime: getThingtime,
		thingtimeRef: thingtimeRef,
		paths: paths,
		loading: loading,
		flushPersistence,
		events: events
	});

	return <ThingtimeContext.Provider value={{ Everything }}>{props?.children}</ThingtimeContext.Provider>;
};
