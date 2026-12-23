# CFOP Algorithm Dataset Attribution

The base algorithm datasets for **F2L (41)**, **OLL (57)**, **PLL (21)**, **COLL (40)**, **WV (27)**, **ZBLL (472)**, and **OLLCP (342)** in this directory are derived and normalized from the open-source MIT-licensed datasets maintained by Spencer Chubb (`spencerchubb/cubingapp`, MIT License), augmented with curated **AF2L** (Advanced F2L) sequences, 4-direction slot/angle transforms, and community/SpeedCubeDB variant popularity rankings.

## Non-Spoiling Setup Scrambles

Every single case (`1,040` base cases across all 8 CFOP subsets, plus all `164` curated 4-slot F2L directions) includes **3 distinct, verified, pure outer-face (`U/R/F/D/L/B`) non-spoiling setup scrambles** so Training never spoils an algorithm by simply reversing its moves:

- **Curated community scrambles** sourced and verified by exact cube-state matching from Roman Strakhov's open-source trainers (`Roman-/zbll` and `Roman-/oll_trainer`, bestsiteever.net).
- **Mathematically computed independent scrambles** solved via the 3x3x3 two-phase Kociemba solver in `cubing/search` (`cubing.js`) with multi-probe prefix/suffix perturbation and strict non-spoiling overlap filtering.

All move sequences and setup scrambles are verified mathematically against `src/modules/cube-engine`.
