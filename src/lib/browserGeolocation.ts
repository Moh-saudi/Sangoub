export interface BrowserGeoFix {
  latitude: number;
  longitude: number;
  accuracy: number;
  isApproximate: boolean;
  isVeryApproximate: boolean;
  accuracyLabel: string;
}

export interface BrowserGeoOptions {
  desiredAccuracyMeters?: number;
  refineWindowMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  geo?: Pick<Geolocation, 'watchPosition' | 'clearWatch'> & Partial<Pick<Geolocation, 'getCurrentPosition'>>;
}

export function formatAccuracyMeters(accuracy: number): string {
  if (!Number.isFinite(accuracy) || accuracy <= 0) return '±? م';
  if (accuracy >= 1000) {
    return `±${(accuracy / 1000).toFixed(1)} كم`;
  }
  return `±${Math.max(1, Math.round(accuracy))} م`;
}

export function describeGeolocationError(err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code?: unknown }).code : undefined;
  if (code === 1) {
    return 'تم رفض صلاحية الموقع. اسمح للمتصفح بالوصول لموقعك من إعدادات الموقع بجانب رابط الصفحة ثم أعد المحاولة.';
  }
  if (code === 2) {
    return 'تعذر تحديد موقعك من الجهاز حاليًا. فعّل خدمة الموقع (GPS) أو اضغط مباشرة على الخريطة.';
  }
  if (code === 3) {
    return 'انتهت مهلة تحديد الموقع. تأكد من تفعيل GPS أو حدد موقعك مباشرة على الخريطة.';
  }
  return 'تعذر الوصول إلى موقعك الحالي؛ تأكد من صلاحية الموقع أو حدد النقطة على الخريطة.';
}

function buildGeoFix(latitude: number, longitude: number, accuracy: number): BrowserGeoFix {
  return {
    latitude,
    longitude,
    accuracy,
    isApproximate: accuracy > 250,
    isVeryApproximate: accuracy > 1000,
    accuracyLabel: formatAccuracyMeters(accuracy),
  };
}

export function getAccurateCurrentPosition(options?: BrowserGeoOptions): Promise<BrowserGeoFix> {
  const desiredAccuracyMeters = options?.desiredAccuracyMeters ?? 45;
  const refineWindowMs = options?.refineWindowMs ?? 2800;
  const timeoutMs = options?.timeoutMs ?? 12000;
  const signal = options?.signal;
  const geo = options?.geo ?? (typeof navigator !== 'undefined' ? navigator.geolocation : undefined);

  if (!geo) {
    return Promise.reject(new Error('المتصفح لا يدعم تحديد الموقع الجغرافي.'));
  }

  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  return new Promise<BrowserGeoFix>((resolve, reject) => {
    let settled = false;
    let watchId: number | undefined;
    let refineTimer: ReturnType<typeof setTimeout> | undefined;
    let overallTimer: ReturnType<typeof setTimeout> | undefined;
    let best: BrowserGeoFix | null = null;

    const cleanup = () => {
      if (watchId !== undefined) {
        try {
          geo.clearWatch(watchId);
        } catch {}
        watchId = undefined;
      }
      if (refineTimer !== undefined) {
        clearTimeout(refineTimer);
        refineTimer = undefined;
      }
      if (overallTimer !== undefined) {
        clearTimeout(overallTimer);
        overallTimer = undefined;
      }
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const finishResolve = (fix: BrowserGeoFix) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(fix);
    };

    const finishReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const onAbort = () => {
      finishReject(new DOMException('Aborted', 'AbortError'));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    overallTimer = setTimeout(() => {
      if (best) {
        finishResolve(best);
      } else {
        finishReject(new Error(describeGeolocationError({ code: 3 })));
      }
    }, timeoutMs);

    try {
      watchId = geo.watchPosition(
        (pos) => {
          if (settled) return;
          const { latitude, longitude } = pos.coords;
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

          const rawAccuracy = pos.coords.accuracy;
          const accuracy = Number.isFinite(rawAccuracy) && rawAccuracy > 0 ? rawAccuracy : 9999;
          const candidate = buildGeoFix(latitude, longitude, accuracy);

          if (!best || candidate.accuracy < best.accuracy) {
            best = candidate;
          }

          if (candidate.accuracy <= desiredAccuracyMeters) {
            finishResolve(best);
            return;
          }

          if (refineTimer === undefined) {
            refineTimer = setTimeout(() => {
              if (best) {
                finishResolve(best);
              }
            }, refineWindowMs);
          }
        },
        (err) => {
          if (settled) return;
          if (err && typeof err === 'object' && 'code' in err && err.code === 1) {
            finishReject(new Error(describeGeolocationError(err)));
            return;
          }
          if (best) {
            finishResolve(best);
          } else {
            finishReject(new Error(describeGeolocationError(err)));
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: timeoutMs,
        }
      );
    } catch (err) {
      finishReject(err instanceof Error ? err : new Error(describeGeolocationError(err)));
    }
  });
}
