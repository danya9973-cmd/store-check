// 예시 데이터: 최근 8주 동안 매장 40곳을 1번씩 점검한 기록
// 항목별 부적합 · 해당없음 비율과 메모는 점검이력_2026Q3.csv 실제 경향에서 따옴
const SAMPLE_RATES = { CS01: .053, CS02: .059, CS03: .09, CS04: .059, CS05: .118, CS06: .05, CS07: .121, FA01: .109, FA02: .106, FA03: .084, FA04: .131, FA05: .093, FA06: .178, FA07: .156, FH01: .078, FH02: .109, FH03: .075, FH04: .146, FH05: .081, FH06: .047, FH07: .093, FH08: .143, SA01: .044, SA02: .109, SA03: .025, SA04: .131, SA05: .109, SA06: .14, ST01: .072, ST02: .044, ST03: .078, ST04: .168, ST05: .137, ST06: .078, ST07: .059, ST08: .056 };
const SAMPLE_NA = { SA03: .227 };
const SAMPLE_MEMO = { FA01: '세척 기록 3일 공란', FA02: '제빙기 내벽 물때', FA03: '교체 예정일 2주 경과', FA04: '후드 필터 기름때', FA06: '화장지 없음', FA07: '필터 먼지 누적', ST01: '도어 고무패킹 손상으로 6℃', ST02: '냉동고 -14℃, 성에 과다', ST03: '우유 1팩 유통기한 1일 경과 · 즉시 폐기', ST04: '개봉 소스류 라벨 없음', ST05: '신규 입고품이 앞쪽', ST06: '원두 박스 바닥 적재', SA02: '비상구 앞 박스 적치', SA04: '멀티탭 3중 연결', SA06: '소독약 기한 경과', CS02: '안내문 신메뉴 미반영', CS05: '창가 좌석 얼룩', CS07: '대장 미비치', FH04: '교체 기록 2주 누락', FH05: '작업대 모서리 오염', FH08: '서명 누락 2명' };

function rng(seed) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }

// 예시 사진: 회색 바탕에 항목명을 적은 작은 그림
function samplePhoto(it) {
  return new Promise(ok => {
    const c = document.createElement('canvas'); c.width = 480; c.height = 360;
    const g = c.getContext('2d');
    g.fillStyle = '#cbd5e1'; g.fillRect(0, 0, 480, 360);
    g.fillStyle = '#334155'; g.textAlign = 'center';
    g.font = 'bold 26px sans-serif'; g.fillText('예시 사진', 240, 160);
    g.font = '20px sans-serif'; g.fillText(`${it.code} ${it.name}`.slice(0, 24), 240, 200);
    c.toBlob(ok, 'image/jpeg', 0.7);
  });
}

async function makeSample() {
  const r = rng(20261221);
  const pool = [...STORES].sort(() => r() - .5).slice(0, 40);
  // 현황 탭 '최근 8주'(이번 주 월요일부터 거슬러 8주) 안에 모두 들어가게
  const now = new Date(); const out = [];
  const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - (start.getDay() + 6) % 7 - 49);
  const span = Math.floor((now - start) / 864e5) + 1;
  for (let k = 0; k < pool.length; k++) {
    const st = pool[k];
    const d = new Date(now); d.setDate(d.getDate() - Math.floor(r() * span));
    if (d.getDay() === 0) d.setDate(d.getDate() - 1);   // 일요일이면 토요일로 (시작일이 월요일이라 범위 안)
    const date = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const weak = 0.6 + r() * 1.2;                               // 매장마다 관리 수준 차이
    const answers = {};
    for (const it of ITEMS) {
      const x = r();
      if (x < (SAMPLE_NA[it.code] || 0)) answers[it.code] = { result: '해당없음' };
      else if (r() < SAMPLE_RATES[it.code] * weak) {
        answers[it.code] = { result: '부적합', memo: SAMPLE_MEMO[it.code] || '현장 확인 필요', photos: it.photoRequired ? [await samplePhoto(it)] : [] };
      } else answers[it.code] = { result: '적합' };
    }
    const t = new Date(date + 'T10:00:00').getTime() + k * 6e4;
    out.push({ id: `EX-${date.replace(/-/g, '')}-${st.code.split('-')[1]}`, date, store: st, inspector: st.sv, status: '완료', sample: true, answers, created: t, updated: t, finished: t });
  }
  return out;
}
