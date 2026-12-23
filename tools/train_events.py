"""訓練「生活變動」判讀模型，輸出 src/events_model.js 與 data/metrics.json。

做法：句子拿掉時間詞後取 1 到 3 個字的字組（含句首句尾記號），每類一個二元邏輯迴歸（L2 正則）。
訓練句在 data/events_train.py，另外撰寫的測試句在 data/events_test.tsv。

用法：python tools/train_events.py
"""
import base64
import json
import re
import struct
import unicodedata
from pathlib import Path

import numpy as np
import scipy.sparse as sp
from scipy.optimize import minimize

ROOT = Path(__file__).resolve().parent.parent
LABELS = ['move', 'busy', 'away', 'money', 'health', 'baby', 'partner', 'elder', 'allergy']
NAMES = {
    'move': '搬家換住處', 'busy': '工作變忙', 'away': '長期不在家', 'money': '收入減少或大筆支出',
    'health': '自己生病住院', 'baby': '迎接小孩', 'partner': '同住人改變', 'elder': '照顧長輩',
    'allergy': '家人過敏',
}
# 詞典特徵：每類一組常見字詞；同一短句內前面出現否定詞就記成否定命中
LEXICON = {
    'move': ['搬', '換房', '租屋', '換租', '遷', '調到', '調職', '調去', '轉調', '收回房', '賣房', '房子要賣', '都更', '移居', '北上', '南下', '回老家', '買房', '預售屋', '分發'],
    'busy': ['加班', '很忙', '忙到', '輪班', '大夜', '夜班', '排班', '值班', '晚班', '晚下班', '很晚', '凌晨', '創業', '開店', '國考', '考試', '唸書', '讀書', '上課', '兼差', '兼職', '升主管', '接案', '值勤', '旺季', '待命'],
    'away': ['出差', '外派', '派駐', '派到', '出國', '留學', '打工度假', '遊學', '當兵', '入伍', '兵役', '受訓', '跑船', '遠洋', '駐點', '巡迴', '國外', '海外', '環遊', '日本', '美國', '澳洲', '中國', '越南', '泰國', '歐洲', '加拿大', '英國', '德國'],
    'money': ['失業', '裁員', '資遣', '減薪', '薪水', '收入', '貸款', '房貸', '車貸', '開銷', '學費', '辭職', '離職', '辭掉', '辭去', '無薪', '留職停薪', '醫藥費', '還債', '手頭', '頭期款', '空窗', '續聘', '燒錢', '吃緊'],
    'health': ['住院', '開刀', '手術', '生病', '化療', '洗腎', '復健', '休養', '靜養', '受傷', '骨折', '石膏', '癌', '身體不好', '行動不便', '治療', '檢查', '回診', '急診', '切除'],
    'baby': ['懷孕', '備孕', '生小孩', '生孩子', '生第', '生寶寶', '寶寶', '嬰', '新生兒', '預產期', '育嬰', '坐月子', '胎', '收養', '當爸', '當媽', '不孕'],
    'partner': ['結婚', '婚禮', '訂婚', '同居', '分手', '離婚', '分居', '室友', '合租', '分租', '搬進來', '另一半', '男友', '女友', '男朋友', '女朋友', '伴侶', '喜酒', '婚後', '一起住', '跟我住'],
    'elder': ['阿公', '阿嬤', '爺爺', '奶奶', '外公', '外婆', '爸媽', '爸爸', '媽媽', '父母', '父親', '母親', '長輩', '公婆', '婆婆', '公公', '岳', '看護', '長照', '失智', '中風', '臥床', '陪病'],
    'allergy': ['過敏', '氣喘', '打噴嚏', '紅疹', '起疹', '鼻炎', '異位性', '蕁麻疹', '呼吸道', '流鼻水', '鼻水', '咳嗽'],
}
NEGATION = re.compile(r'(不打算|沒打算|沒有打算|沒有要|沒要|不會|不想|不考慮|沒考慮|沒有計畫|不用|不太|沒有|不)')

# 時間詞要和 src/engine.js 的 TIME_WORDS 一致
TIME_WORDS = re.compile(
    r'大後年|後年|明年|今年|下半年|上半年|年底|年初|下下個月|下個月|下月|這個月|最近|接下來|'
    r'(?:[0-9零一二兩三四五六七八九十半幾]+)(?:年|個月)(?:後|內|左右|之後|以後)?|'
    r'畢業(?:以後|之後|後)|退休(?:以後|之後|後)|之後|以後|將來|未來')
SPLIT = re.compile(r'[\s，。；！？、,.;!?~～()（）「」『』"\'\-—_=+*/\\|…]+')
THRESHOLD = 0.45


def pack(model):
    """權重乘 1000 存成 16 位元整數（低位元組在前半、高位元組在後半），檔案小、手機讀得快。數值和原本三位小數完全相同。"""
    keys = list(model['weights'])
    cols = len(model['labels'])
    ints = [round(model['weights'][k][c] * 1000) for c in range(cols) for k in keys]
    raw = struct.pack(f'<{len(ints)}h', *ints)
    head = {k: v for k, v in model.items() if k != 'weights'}
    dump = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    return (
        '// 由 tools/train_events.py 產生：生活變動判讀模型的權重\n'
        '(function (root) {\n'
        '  const MODEL = ' + dump(head) + ';\n'
        '  const KEYS = ' + dump('\t'.join(keys)) + '.split("\\t");\n'
        '  const DATA = "' + base64.b64encode(raw[0::2] + raw[1::2]).decode() + '";\n'
        '  const b = atob(DATA), n = b.length / 2;\n'
        '  const W = new Int16Array(n);\n'
        '  for (let i = 0; i < n; i++) W[i] = b.charCodeAt(i) | (b.charCodeAt(n + i) << 8);\n'
        '  const at = new Map(KEYS.map((k, i) => [k, i]));\n'
        '  // 一個片段對各類變動的權重；沒看過的片段回傳 null\n'
        '  MODEL.row = g => { const i = at.get(g); return i === undefined ? null : MODEL.labels.map((_, c) => W[c * KEYS.length + i] / 1000); };\n'
        "  if (typeof module !== 'undefined') module.exports = MODEL;\n"
        '  root.EVENT_MODEL = MODEL;\n'
        "})(typeof window !== 'undefined' ? window : globalThis);\n")


def normalize(text):
    t = unicodedata.normalize('NFKC', text).lower()
    t = TIME_WORDS.sub('', t)
    return re.sub(r'[0-9]+', '0', t)


def grams(text):
    out = set()
    for clause in [c for c in SPLIT.split(normalize(text)) if c]:
        s = '^' + clause + '$'
        for size in (1, 2, 3):
            for i in range(len(s) - size + 1):
                g = s[i:i + size]
                if g not in ('^', '$'):
                    out.add(g)
    return out


def lexicon_hits(text):
    """回傳 (命中, 否定命中)，以短句為單位判斷否定。"""
    hit, neg = set(), set()
    for clause in [c for c in SPLIT.split(normalize(text)) if c]:
        for code, words in LEXICON.items():
            for w in words:
                for m in re.finditer(re.escape(w), clause):
                    before = clause[max(0, m.start() - 4):m.start()]
                    (neg if NEGATION.search(before) else hit).add(code)
    return hit, neg


def load_train():
    scope = {}
    exec((ROOT / 'data' / 'events_train.py').read_text(encoding='utf-8'), scope)
    return [line.split('\t', 1) for line in scope['TRAIN'].strip().splitlines()]


def load_test(name='events_test.tsv'):
    text = (ROOT / 'data' / name).read_text(encoding='utf-8')
    return [line.split('\t', 1) for line in text.strip().splitlines()]


def to_set(codes):
    return set(codes.split(',')) - {'none'}


def vectorize(texts, vocab):
    rows, cols, vals = [], [], []
    d, n = len(vocab), len(LABELS)
    for r, t in enumerate(texts):
        g = grams(t)
        if not g:
            continue
        v = 1.0 / np.sqrt(len(g))
        for x in g:
            j = vocab.get(x)
            if j is not None:
                rows.append(r)
                cols.append(j)
                vals.append(v)
        hit, neg = lexicon_hits(t)
        for k, code in enumerate(LABELS):
            for offset, found in ((0, code in hit), (n, code in neg)):
                if found:
                    rows.append(r)
                    cols.append(d + offset + k)
                    vals.append(1.0)
    return sp.csr_matrix((vals, (rows, cols)), shape=(len(texts), d + 2 * n))


def fit_one(X, y, lam=0.05, pos_weight=6.0):
    w_s = np.where(y > 0, pos_weight, 1.0)
    d = X.shape[1]

    def obj(p):
        w, b = p[:d], p[d]
        z = X @ w + b
        loss = np.sum(w_s * (np.logaddexp(0, z) - y * z)) + 0.5 * lam * (w @ w)
        g = w_s * (1 / (1 + np.exp(-z)) - y)
        return loss, np.concatenate([X.T @ g + lam * w, [g.sum()]])

    res = minimize(obj, np.zeros(d + 1), jac=True, method='L-BFGS-B', options={'maxiter': 500})
    return res.x[:d], res.x[d]


def train(rows):
    texts = [t for _, t in rows]
    vocab = {}
    for t in texts:
        for g in sorted(grams(t)):
            vocab.setdefault(g, len(vocab))
    X = vectorize(texts, vocab)
    W, B = [], []
    for code in LABELS:
        y = np.array([1.0 if code in to_set(c) else 0.0 for c, _ in rows])
        w, b = fit_one(X, y)
        W.append(w)
        B.append(b)
    return vocab, np.array(W), np.array(B)


def predict(texts, vocab, W, B, threshold=THRESHOLD, union=False):
    X = vectorize(texts, vocab)
    P = 1 / (1 + np.exp(-(X @ W.T + B)))
    out = []
    for t, row in zip(texts, P):
        labels = {LABELS[k] for k, p in enumerate(row) if p >= threshold}
        hit, neg = lexicon_hits(t)
        if union:
            labels |= hit
        out.append(labels - (neg - hit))
    return out


def keyword_predict(texts):
    """對照組：只用詞典比對（含否定判斷）。"""
    return [lexicon_hits(t)[0] for t in texts]


def score(truth, pred):
    exact = sum(a == b for a, b in zip(truth, pred)) / len(truth)
    tp = sum(len(a & b) for a, b in zip(truth, pred))
    fp = sum(len(b - a) for a, b in zip(truth, pred))
    fn = sum(len(a - b) for a, b in zip(truth, pred))
    precision = tp / (tp + fp) if tp + fp else 0
    recall = tp / (tp + fn) if tp + fn else 0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0
    return {'accuracy': round(exact, 4), 'precision': round(precision, 4),
            'recall': round(recall, 4), 'f1': round(f1, 4)}


def cross_validate(rows, folds=5):
    """在訓練句上挑判定方式與門檻。"""
    order = np.random.RandomState(7).permutation(len(rows))
    results = {}
    for k in range(folds):
        hold = set(order[k::folds].tolist())
        tr = [r for i, r in enumerate(rows) if i not in hold]
        te = [rows[i] for i in sorted(hold)]
        vocab, W, B = train(tr)
        for union in (False, True):
            for th in (0.3, 0.4, 0.5, 0.6, 0.7):
                pred = predict([t for _, t in te], vocab, W, B, th, union)
                results.setdefault((union, th), []).extend(zip([to_set(c) for c, _ in te], pred))
    return {key: score([a for a, _ in v], [b for _, b in v]) for key, v in results.items()}


def main():
    import sys
    name = next((a for a in sys.argv[1:] if not a.startswith('--')), 'events_test.tsv')
    rows, test = load_train(), load_test(name)
    if '--cv' in sys.argv:
        for key, val in sorted(cross_validate(rows).items()):
            print(key, val)
        return
    vocab, W, B = train(rows)
    texts = [t for _, t in test]
    truth = [to_set(c) for c, _ in test]
    model_pred = predict(texts, vocab, W, B)
    kw_pred = keyword_predict(texts)
    per_class = {}
    for code in LABELS:
        only = lambda sets: [x & {code} for x in sets]
        per_class[code] = {'name': NAMES[code], 'n': sum(code in x for x in truth),
                           'model': score(only(truth), only(model_pred)),
                           'keyword': score(only(truth), only(kw_pred))}
    wins = [{'text': t, 'truth': sorted(a), 'keyword': sorted(c)}
            for t, a, b, c in zip(texts, truth, model_pred, kw_pred) if a == b != c]
    metrics = {
        'train': len(rows), 'test': len(test), 'classes': len(LABELS), 'threshold': THRESHOLD,
        'model': score(truth, model_pred),
        'keyword': score(truth, kw_pred),
        'per_class': per_class,
        'wins': wins,
    }
    errors = [{'text': t, 'truth': sorted(a), 'pred': sorted(b)}
              for t, a, b in zip(texts, truth, model_pred) if a != b]
    (ROOT / 'data' / 'metrics.json').write_text(
        json.dumps({**metrics, 'errors': errors}, ensure_ascii=False, indent=1), encoding='utf-8')

    d = len(vocab)
    keep = np.where(np.abs(W[:, :d]).max(axis=0) > 0.02)[0]
    inv = {j: g for g, j in vocab.items()}
    weights = {inv[int(j)]: [round(float(x), 3) for x in W[:, j]] for j in keep}
    model = {'labels': LABELS, 'names': NAMES, 'bias': [round(float(x), 4) for x in B],
             'threshold': THRESHOLD, 'trained': len(rows), 'weights': weights,
             'lexicon': LEXICON, 'lexiconWeights': [[round(float(x), 3) for x in W[:, d + k]] for k in range(2 * len(LABELS))]}
    js = pack(model)
    (ROOT / 'src' / 'events_model.js').write_text(js, encoding='utf-8')
    print(json.dumps({k: v for k, v in metrics.items() if k not in ('per_class', 'wins')}, ensure_ascii=False))
    print('錯誤', len(errors))
    for e in errors:
        print('  ', e['text'], e['truth'], '->', e['pred'])
    print('權重字組', len(weights))


if __name__ == '__main__':
    main()
