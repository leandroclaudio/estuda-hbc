/**
 * Sincronização na nuvem via Firebase Auth (Google e E-mail/Senha) e Cloud Firestore.
 * O aplicativo continua funcionando 100% no localStorage caso o Firebase não
 * esteja configurado ou o usuário esteja desconectado.
 */
(function () {
  "use strict";

  const DEVICE_ID_KEY = "concurso_ciclo_device_id";
  let appInitialized = false;
  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubscribeSnapshot = null;
  let pushTimerId = null;
  let hasPendingLocalPush = false;
  let callbacks = null;

  function getDeviceId() {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = AppUtils.generateId("dev");
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  }

  function isConfigured() {
    const cfg = window.FIREBASE_CONFIG;
    return Boolean(
      cfg &&
        typeof cfg.apiKey === "string" &&
        cfg.apiKey.trim() &&
        typeof cfg.authDomain === "string" &&
        cfg.authDomain.trim() &&
        typeof cfg.projectId === "string" &&
        cfg.projectId.trim() &&
        typeof window.firebase !== "undefined"
    );
  }

  function notifyStatus(syncState, extra) {
    if (callbacks && typeof callbacks.onStatusChange === "function") {
      callbacks.onStatusChange({
        configured: isConfigured(),
        user: currentUser,
        syncState,
        ...(extra || {}),
      });
    }
  }

  function getUserDocRef(uid) {
    return db.collection("users").doc(uid).collection("appData").doc("state");
  }

  function detachSnapshot() {
    if (typeof unsubscribeSnapshot === "function") {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
  }

  async function pushStateNow(explicitState) {
    if (!currentUser || !db) return;
    const stateToSave = explicitState || callbacks.getState();
    const payload = {
      ...stateToSave,
      updatedAt: stateToSave.updatedAt || Date.now(),
      lastDeviceId: getDeviceId(),
    };

    hasPendingLocalPush = false;
    notifyStatus("syncing");
    try {
      await getUserDocRef(currentUser.uid).set(payload);
      notifyStatus("synced");
    } catch (err) {
      console.error("Erro ao salvar no Firestore:", err);
      hasPendingLocalPush = true;
      notifyStatus("error", { message: err.message });
    }
  }

  function schedulePush() {
    if (!currentUser || !db) return;
    hasPendingLocalPush = true;
    notifyStatus("syncing");
    if (pushTimerId) {
      window.clearTimeout(pushTimerId);
    }
    pushTimerId = window.setTimeout(() => {
      pushTimerId = null;
      pushStateNow();
    }, 550);
  }

  function attachRealtimeListener(uid) {
    detachSnapshot();
    const myDeviceId = getDeviceId();

    unsubscribeSnapshot = getUserDocRef(uid).onSnapshot(
      (docSnap) => {
        if (!docSnap.exists || docSnap.metadata.hasPendingWrites) return;
        const data = docSnap.data();
        if (!data || data.lastDeviceId === myDeviceId) return;

        try {
          const remoteState = AppStorage.sanitizeState(data);
          const localState = callbacks.getState();
          // Junta em vez de substituir: registros feitos offline em outro
          // aparelho não se perdem, e exclusões são respeitadas.
          const merged = AppStorage.mergeStates(localState, remoteState);
          const localSig = AppStorage.contentSignature(localState);
          const mergedSig = AppStorage.contentSignature(merged);
          const remoteSig = AppStorage.contentSignature(remoteState);
          if (mergedSig !== localSig) {
            callbacks.onRemoteState(merged);
            callbacks.onToast("Dados atualizados da nuvem.", "success");
          }
          if (mergedSig !== remoteSig) {
            // A nuvem não tem tudo que este aparelho tem: reenvia a versão combinada
            schedulePush();
          } else {
            notifyStatus("synced");
          }
        } catch (err) {
          console.warn("Ignorando snapshot remoto inválido:", err);
        }
      },
      (err) => {
        console.warn("Listener Firestore interrompido:", err);
        notifyStatus("error", { message: err.message });
      }
    );
  }

  async function handleSignedIn(user) {
    currentUser = user;
    notifyStatus("syncing");

    try {
      const docRef = getUserDocRef(user.uid);
      const snap = await docRef.get();
      const localState = callbacks.getState();

      if (!snap.exists) {
        await pushStateNow(localState);
        attachRealtimeListener(user.uid);
        return;
      }

      const cloudState = AppStorage.sanitizeState(snap.data());
      const localHasData = AppStorage.hasMeaningfulData(localState);

      if (!localHasData) {
        callbacks.onRemoteState(cloudState);
        notifyStatus("synced");
        attachRealtimeListener(user.uid);
        return;
      }

      // Os dois lados têm dados: guarda uma cópia local e junta tudo
      AppStorage.createSnapshot(localState, "Antes de juntar com a nuvem");
      const merged = AppStorage.mergeStates(localState, cloudState);
      const mergedSig = AppStorage.contentSignature(merged);
      if (mergedSig !== AppStorage.contentSignature(localState)) {
        callbacks.onRemoteState(merged);
      }
      if (mergedSig !== AppStorage.contentSignature(cloudState)) {
        await pushStateNow(merged);
        callbacks.onToast("Dados deste aparelho e da nuvem foram combinados.", "success");
      } else {
        notifyStatus("synced");
      }
      attachRealtimeListener(user.uid);
    } catch (err) {
      console.error("Erro na sincronização inicial:", err);
      notifyStatus("error", { message: err.message });
      callbacks.onToast("Erro ao conectar com o Firestore: " + err.message, "error");
    }
  }

  function initCloud(userCallbacks) {
    callbacks = userCallbacks;

    if (!isConfigured()) {
      notifyStatus("unconfigured");
      return;
    }

    try {
      if (!appInitialized) {
        if (!firebase.apps.length) {
          firebase.initializeApp(window.FIREBASE_CONFIG);
        }
        auth = firebase.auth();
        db = firebase.firestore();
        // Habilita cache offline do Firestore quando suportado
        if (typeof db.enablePersistence === "function") {
          db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
        }
        appInitialized = true;
      }

      auth.onAuthStateChanged((user) => {
        if (user) {
          handleSignedIn(user);
        } else {
          currentUser = null;
          detachSnapshot();
          notifyStatus("signed-out");
        }
      });

      window.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && hasPendingLocalPush) {
          if (pushTimerId) {
            window.clearTimeout(pushTimerId);
            pushTimerId = null;
          }
          pushStateNow();
        }
      });
    } catch (err) {
      console.error("Erro ao inicializar Firebase:", err);
      notifyStatus("error", { message: err.message });
    }
  }

  async function signInWithGoogle() {
    if (!auth) throw new Error("Firebase não configurado.");
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(provider);
    } catch (err) {
      if (err && (err.code === "auth/popup-blocked" || err.code === "auth/operation-not-supported-in-this-environment")) {
        await auth.signInWithRedirect(provider);
      } else {
        throw err;
      }
    }
  }

  async function signInWithEmail(email, password) {
    if (!auth) throw new Error("Firebase não configurado.");
    await auth.signInWithEmailAndPassword(email, password);
  }

  async function registerWithEmail(email, password) {
    if (!auth) throw new Error("Firebase não configurado.");
    await auth.createUserWithEmailAndPassword(email, password);
  }

  async function signOut() {
    if (!auth) return;
    if (pushTimerId) {
      window.clearTimeout(pushTimerId);
      pushTimerId = null;
    }
    if (hasPendingLocalPush) {
      await pushStateNow();
    }
    detachSnapshot();
    await auth.signOut();
  }

  window.AppCloud = {
    isConfigured,
    initCloud,
    schedulePush,
    pushStateNow,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    signOut,
  };
})();
