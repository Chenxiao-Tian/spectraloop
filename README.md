# SpectraLoop

[**打开交互演示**](https://chenxiao-tian.github.io/spectraloop/) · [直达误判案例](https://chenxiao-tian.github.io/spectraloop/?case=AG000060&ce=20&model=cosine) · [模型评测](https://chenxiao-tian.github.io/spectraloop/#eval) · [实验设计 / Methods](METHODS.md) · [数据来源](data/README.md) · [MIT](LICENSE)

![SpectraLoop · Two measured Imazapyr spectra from MassBank](media/mirror.svg)

**相似度 0.9982，为什么还要人工复核？** 两种化合物共享一个占主导的峰。用余弦相似度检索，错误候选以 0.0024 的优势压过正确答案。这个例子里，榜首的分数掩盖了两个候选有多难区分。

SpectraLoop 是一个面向质谱证据的 AI for AI 开源实验。系统从旧模型的误判中挑选难例，重新训练候选模型，按开发集表现决定是否替换，再用另一个来源的实测谱检验收益与代价。它也会保留训练后表现退步的结果。

*An offline, reproducible benchmark for cross-condition MS/MS retrieval. Inspect each spectrum, compare seven scoring methods and audit what happens when the correct reference is missing. No account, API key, GPU or server is needed to run the bundled demo.*

## 90 秒现场演示

1. **看一次高分误判。** 在「检索工作台」点「高分误判」。查询 AG000060 的主峰在 m/z 194.9177。点第二行 AG000059，再点第一行 AG000040，观察两张参考谱。把最低分差从 0.05 降到 0，看判读如何从复核变成错误接收。
2. **检验模型是否会拒绝。** 进入「模型评测」，重置规则并点选 Logistic。移除正确答案后，它仍会在 126 次中接收 66 次。启用开发集分数门槛，错误接收降至 8 次，库内需要人工复核的查询也从 12 次增至 42 次。
3. **追问更新是否值得。** 在「迭代记录」切换为更重视去峰表现的规则。候选模型在开发集去峰测试上多答对 2 次，原始谱却少答对 6 次。查看两种规则各自选中模型的外部表现。「导出报告」会保存当前条件下七种方法的逐例 JSON。

浏览器使用真实峰表和导出的模型权重，在本机重新计算特征、分数、排序与复核决定。训练和交叉验证由 Python 完成。页面回放训练记录，也允许改变替换规则。所有移除峰或移除候选的操作都是模拟压力测试。

## 结果

Tübingen 的 128 张谱图来自 31 种化合物，用于三折分组验证和最终训练。Agilent 的 63 张谱图来自另外 20 种化合物，用于独立来源复评。每张查询谱分别到另两个碰撞能量标签的同极性参考库中检索，共 126 次。每个条件的分母均为 126。

| 评分方法 | 原始首位命中 | 去峰首位命中 | 库内接收 | 接收中错误 | 移除真值后误接收 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cosine | 120 | 110 | 107 | 2 | 23 |
| √ Cosine | 120 | 112 | 114 | 2 | 39 |
| Entropy | 120 | 112 | 113 | 2 | 31 |
| Weighted Entropy | 120 | 114 | 112 | 0 | 35 |
| **Logistic，开发集入选** | **120** | **114** | **114** | **0** | **66** |
| Replay，难例回放 | 120 | 115 | 114 | 0 | 63 |
| MLP，单隐藏层 | 120 | 113 | 116 | 1 | 51 |

后三列使用原始谱图，分差至少为 0.05，关闭额外分数门槛。各方法的分数尺度不同，不能把同一分差当成相同置信度。逐项数据见 [run.json](data/run.json)。

**结论有边界。** 原始检索中，入选模型相对余弦纠正 1 次，同时引入 1 次新错误。去峰后增加 4 次命中，与加权谱熵持平。按查询化合物聚类，去峰差值的 95% 自助区间约为 0 至 8.73 个百分点。只有 20 个外部化合物，现有结果不足以证明普遍优势。

**必须报告的对照。** 这个小库里，仅用前体质量窗口就能唯一命中 126/126。隐藏前体字段，是为了单独检验峰表能提供多少证据。峰表本身可能含前体峰。此任务不代表完整的化合物鉴定能力。

## Reproduce

Download [the self-contained HTML](https://raw.githubusercontent.com/Chenxiao-Tian/spectraloop/main/docs/index.html) and open it locally, or clone the repository. No CDN assets are loaded. To retrain and check the published experiment, use Python 3.12 and Node 20 or later.

```bash
git clone https://github.com/Chenxiao-Tian/spectraloop.git
cd spectraloop
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m spectraloop.run
python -m unittest discover -s tests -v
node tests/parity.cjs
```

The build regenerates [model parameters and metrics](data/run.json), [the standalone demo](docs/index.html), per-query decisions in `build/queries.json` and a Python/JavaScript parity fixture in `build/parity.json`. The pinned peak tables are bundled. [Reconstruct the data](data/README.md#rebuild-and-verify) separately if needed.

| Directory | Purpose |
| --- | --- |
| [spectraloop](spectraloop) | Peak assignment, features, model fitting, failure replay, selection and evaluation |
| [ui](ui) | No-build JavaScript inference engine, interactive mirror plot and audit report |
| [tests](tests) | Leakage checks, numerical invariants, sklearn export and cross-runtime decision parity |
| [tools](tools) | Rebuild the pinned input table and README figure |

## Sources and scope

The analytical scores use independent implementations informed by [matchms CosineGreedy](https://matchms.readthedocs.io/en/latest/_modules/matchms/similarity/CosineGreedy.html) and [MSEntropy](https://github.com/YuanyueLiLab/MSEntropy). The learned models actually train with [scikit-learn](https://github.com/scikit-learn/scikit-learn). No third-party pretrained weights are used.

Code is [MIT](LICENSE). Adapted MassBank peak tables and their embedded copies retain **CC BY** attribution to Lege S & Zwiener C (Environmental Analytical Chemistry, University of Tuebingen) and Rennie E & McEachran A (Agilent Technologies). See [data attribution and transformations](data/README.md).

Independent research software by Chenxiao Tian. Public reference data only. No institutional affiliation or endorsement is implied. There is no live instrument connection, prospective wet-lab validation or clinical decision support.
