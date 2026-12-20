export const realClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: handle => clearTimeout(handle),
};

// The adapter owns rules; this controller owns the real-time presentation phases.
export function createMatch({ adapter, human, options = {}, clock = realClock,
  random = Math.random, computeAI, onChange = () => {}, rotationMs = 500, settlementMs = 1200, aiDelayMs,
  isHuman = id => id===human }) {
  let state, stage, actor, deadline, stageDeadline, notice, settlement, animation, attempt;
  let generation = 0;
  let timers = [];
  let cancelAI = null;
  let stopped = false;
  let log = [];
  let humanTurn=false;

  function snapshot(viewer=human) {
    const viewerNotice=stage==='turn'?(humanTurn?(actor===viewer?'나의 차례':`${actor} 진행 중`):`${actor} AI 생각 중`):notice;
    return { state: adapter.viewState?.(state, viewer) ?? state, human:viewer, stage, actor, deadline, stageDeadline, notice:viewerNotice, settlement, animation, attempt,
      humanTurn,canAct:stage==='turn'&&humanTurn&&actor===viewer,turnToken:generation,revision:log.length,
      log: adapter.visibleLog?.(log, state, viewer) ?? [...log] };
  }

  function emit() { onChange(snapshot()); }

  function clearWork() {
    generation++;
    for (const timer of timers) clock.clearTimeout(timer);
    timers = [];
    cancelAI?.();
    cancelAI = null;
  }

  function later(ms, callback) {
    const token = generation;
    const handle = clock.setTimeout(() => {
      timers = timers.filter(timer => timer !== handle);
      if (!stopped && token === generation) callback();
    }, ms);
    timers.push(handle);
  }

  function beginTurn() {
    clearWork();
    stageDeadline=null;
    animation = null;
    settlement = null;
    if (adapter.finished(state)) {
      stage = 'finished'; actor = null; deadline = null;
      notice = '경기 종료'; emit();
      if (adapter.replay?.(state)) {
        const replayDelay=adapter.replayDelayMs??2500;
        stageDeadline=clock.now()+replayDelay;notice = '무승부 · 자동 재경기'; emit();
        later(replayDelay, () => { state = adapter.start(options, random, ++attempt); beginTurn(); });
      }
      return;
    }
    const turn = adapter.turn(state);
    actor = turn.actor;
    stage = 'turn';
    humanTurn=isHuman(actor);
    const duration = turn.duration;
    deadline = clock.now() + duration;
    notice = humanTurn ? '나의 차례' : `${actor} AI 생각 중`;
    const token = generation;
    later(duration, () => {
      const reason = humanTurn ? 'human-timeout' : 'ai-timeout';
      commit(adapter.fallback(state), reason);
    });
    emit();
    if (humanTurn) return;

    const waitMs = aiDelayMs ?? (5000 + Math.floor(random() * 10001));
    const readyAt = clock.now() + waitMs;
    let result, failed = false, ready = false;
    function tryAI() {
      if (stopped || generation !== token || !ready || clock.now() < readyAt) return;
      if (clock.now() >= deadline) commit(adapter.fallback(state), 'ai-timeout');
      else if (!failed && adapter.validate(state, actor, result) === null) commit(result, 'ai');
      else commit(adapter.fallback(state), failed ? 'ai-error-fallback' : 'ai-invalid-fallback');
    }
    later(waitMs, tryAI);
    try {
      const cancel = computeAI({ game: adapter.id, state: adapter.publicState(state, actor), actor, seed: random() },
        (error, action) => {
          if (stopped || token !== generation) return;
          result = action; failed = Boolean(error); ready = true;
          tryAI();
        });
      if (token === generation) cancelAI = cancel;
      else cancel?.();
    } catch {
      failed = true; ready = true; tryAI();
    }
  }

  function commit(action, source) {
    const previous = state;
    const result = adapter.apply(state, actor, action, source);
    if (!result.ok) return result;
    if (adapter.continueTurn?.(previous, result.state, actor, action)) {
      log.push({ actor, action, source, time: clock.now() });
      state = result.state;
      emit();
      return result;
    }
    clearWork();
    log.push({ actor, action, source, time: clock.now() });
    state = result.state;
    settlement = result.settlement ?? null;
    deadline = null;
    stageDeadline=null;
    function afterAnimation() {
      animation = null;
      if (settlement) {
        stage = 'settlement'; stageDeadline=clock.now()+settlementMs;notice = `${settlement.round}라운드 정산`; emit();
        later(settlementMs, beginTurn);
      } else beginTurn();
    }
    animation = adapter.animation?.(previous, result, action, source) ?? null;
    if (animation) {
      const duration=animation.duration??rotationMs;
      stage = 'animation';stageDeadline=clock.now()+duration;notice = animation.notice; emit();
      later(duration, afterAnimation);
    } else afterAnimation();
    return result;
  }

  function submitFor(playerId,action) {
    if (stopped || stage !== 'turn' || !humanTurn || actor !== playerId) return { ok: false, error: 'INPUT_LOCKED' };
    if (clock.now() >= deadline) return { ok: false, error: 'TIME_EXPIRED' };
    const result = commit(action, 'human');
    return adapter.viewState && result.state ? { ...result, state: adapter.viewState(result.state, playerId) } : result;
  }
  const submit=action=>submitFor(human,action);

  function reset({deferStart=false}={}) {
    clearWork(); stopped = false; log = []; attempt = 1;
    state = adapter.start(options, random, attempt);
    if(deferStart){stage='intro';actor=null;deadline=null;stageDeadline=null;settlement=null;animation=null;notice='경기장 입장';emit();}
    else beginTurn();
  }

  function dispose() { stopped = true; clearWork(); }

  return { reset, startTurn(){if(!stopped&&stage==='intro')beginTurn();},
    skipSettlement(){if(stopped||stage!=='settlement')return false;beginTurn();return true;},
    submit, submitFor, dispose, snapshot, now: clock.now };
}
