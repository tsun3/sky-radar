# 上空レーダー（Sky Radar）

iPhone の Safari でホーム画面に追加して使う、上空の航空機レーダーです。
いま上空や近くを飛んでいる旅客機・ヘリコプター・軍用機を表示します。それぞれが **どの方角に、どれくらいの角度で見上げると見えるか** もわかります。

<p>
  <img src="docs/screenshot-radar.jpg" width="270" alt="背景地図つきのレーダー画面（サンプルデータ）">
  <img src="docs/screenshot-compass.jpg" width="270" alt="コンパス連動でヘリを選択した画面。地図も向きに合わせて回る（サンプルデータ）">
</p>

## できること

### レーダー
観測者を中心にした画面です。
- 距離リング（1-2-5刻み）、5°・30°の目盛り、方位、スイープ
- 機首方向つきのシンボル、30秒先までの速度ベクトル、航跡
- 2行のデータタグ。重ならないように配置し、ズームアウト時は数を減らします
- 左端の高度テープ（0〜12,000 m）

### フィルターとターゲットカード
- フィルター（件数つき）：すべて／ヘリ／軍用／低空（1,000 m未満）／緊急
- ターゲットカード：最寄りの機体を自動で表示し、タップした機体は固定表示します
  - 方角・見上げ角・距離・相対方向・高度・昇降率・速度・最接近（CPA）
  - 2分間の高度グラフ

### 向きと位置
- **コンパス連動**：iPhone の向きに合わせて画面が回ります（ヘディングアップ）。磁北は真北に補正します（WMM2025）
- **位置**：GPS／プリセット（主要空港など）／手入力（地図アプリの「緯度, 経度」を貼り付け可）

### 背景地図とピンチズーム
- **背景地図**：レーダーの円の内側に、暗い配色の地図（OpenFreeMap）を表示します
  - 海岸線、主要な道路、鉄道、県境、地名、空港名を描きます。範囲が狭いときは滑走路も描きます
  - 地名は日本語（name:ja）／英語（name:en）で、言語の切り替えに合わせて変わります
  - コンパス連動中は地図も回ります。地名は正立のままです
  - 機体の位置は地図と同じ計算（MapLibre の map.project）で求めるので、地上の機体は駐機場や滑走路の上に重なります
  - 設定で OFF にできます。OFF の間は地図のライブラリも読み込みません
- **ピンチズーム**：2本指のピンチで、1〜200 km の範囲を途切れなく拡大・縮小します。中心は常に観測位置です
  - PC ではトラックパッドのピンチやマウスホイールでも操作できます
  - ＋／−ボタンは 1・2・5 刻みの値（10 → 20 → 50 km …）に進みます
  - 機体データの再取得は、指を離して 0.5 秒後に、取得範囲を広げる必要があるときだけ行います

### データと表示
- **データ元の自動切替**：adsb.fi → adsb.lol → ADS-B Exchange（APIキー設定時）
- **言語と単位**：日本語／英語。単位（m・ft／km/h・kt／km・nm）は言語とは別に選べます
- **デモモード**：実データの代わりにサンプルの機体を表示します

## 計算方法

| 項目 | 方法 |
| --- | --- |
| 距離 | haversine |
| 方角 | 初期方位（initial bearing） |
| 見上げ角 | atan2(機体高度 − 自分の高度 − d²/2R, d)（地球の丸みを考慮） |
| 高度 | alt_geom、なければ alt_baro |
| 最接近 | t = −(r·v)/\|v\|²、d = \|r + v·t\|。t < 0 は「遠ざかっている」 |
| ヘリ | 機体カテゴリ A7、または機種コードがヘリの一覧にある |
| 軍用 | dbFlags の bit 0 |
| 低空 | 飛行中で 1,000 m 未満（alt_baro が "ground" なら地上） |
| 緊急 | squawk 7500/7600/7700、または emergency が none 以外 |
| 地図との位置合わせ | Web Mercator（map.project）。地図の拡大率は、観測地点で地図上の距離と haversine の距離が一致するように決めます |

## データ元と利用条件

| データ元 | 取得方法 | 条件 |
| --- | --- | --- |
| [adsb.fi](https://adsb.fi/) | 中継経由（優先） | 個人・非商用の利用に限る。クレジットとリンクを画面下部に表示 |
| [adsb.lol](https://adsb.lol/) | 中継経由（予備） | ODbL。クレジットを表示 |
| [ADS-B Exchange](https://www.adsbexchange.com/)（RapidAPI） | ブラウザから直接 | 自分の API キーが必要。月 1 万回まで、更新は 15 秒ごと |
| [OpenFreeMap](https://openfreemap.org/)（背景地図） | ブラウザから直接 | 無料、キー・登録不要。OpenFreeMap / © OpenMapTiles / © OpenStreetMap の表示が必要（画面下部に表示） |

- ADS-B Exchange のキーは設定画面で入力します。この端末の localStorage にだけ保存し、コードには含めません。
- airplanes.live は有料またはフィーダー限定になったため使っていません。
- ADS-B などを発信していない機体は表示されません。

## 中継（Cloudflare Worker）について

adsb.fi と adsb.lol の API は、ブラウザからの直接呼び出し（CORS）を許可していません。
そのため、Cloudflare Workers で動く小さな中継（`worker/`）を経由します。中継の動作は次のとおりです。

- 許可したオリジン（GitHub Pages と localhost）にだけ応答し、CORS ヘッダを付けます
- 応答を 3 秒キャッシュし、上流へは 1 秒に 1 回までしか送りません
- 開発中は、同じ中継コードが Vite の開発サーバーの `/relay` で動きます

Cloudflare の無料プラン（1 日 10 万リクエスト）で足ります。

## 開発

```sh
npm install
npm run dev       # http://localhost:5173 （/relay に中継が入っています）
npm test          # Vitest
npm run build     # dist/ に静的ファイルを出力
npm run preview   # ビルド結果の確認（こちらも /relay あり）
npm run icons     # public/favicon.svg からアイコン PNG を作り直す（Playwright が必要）
```

HTTPS プロキシが必要なネットワークでは、`NODE_USE_ENV_PROXY=1 npm run dev` で起動すると中継がプロキシを使います。

### URL パラメータ（確認用。設定には保存されません）

| パラメータ | 例 | 内容 |
| --- | --- | --- |
| `demo` | `?demo=1` | サンプルデータで表示 |
| `lang` | `?lang=en` | 言語 |
| `lat` `lon` `alt` | `?lat=35.5494&lon=139.7798&alt=6` | 観測位置（高度は m） |
| `range` | `?range=20` | 表示範囲（km、1〜200） |
| `map` | `?map=0` | 背景地図の ON/OFF |
| `heading` | `?heading=40` | コンパスの向きを固定（PCでの確認用） |
| `select` | `?select=86e4a1` | 機体を選択（ICAO 24bit アドレス） |
| `filter` | `?filter=heli` | `all` `heli` `mil` `low` `emg` |

## GitHub Pages への公開手順

### 1. GitHub Pages を有効にする

リポジトリの **Settings → Pages → Build and deployment** で、Source を **GitHub Actions** にします。

### 2. 中継を自動でデプロイする設定（実データの表示に必要）

1. Cloudflare のアカウントを作ります（無料）。
2. ダッシュボードの **Workers & Pages** を一度開き、`workers.dev` のサブドメインを決めます（初回のみ）。
3. **My Profile → API Tokens → Create Token** で、テンプレート **Edit Cloudflare Workers** からトークンを作ります。
4. アカウント ID を控えます。Workers & Pages の概要ページか、アカウントのホームに表示されています。
5. GitHub の **Settings → Secrets and variables → Actions → New repository secret** で、次を登録します。
   - `CLOUDFLARE_API_TOKEN`：手順 3 のトークン
   - `CLOUDFLARE_ACCOUNT_ID`：手順 4 のアカウント ID
   - `ADSBLOL_API_KEY`（任意）：adsb.lol の API キーがある場合
6. 公開先が `https://tsun3.github.io` 以外になる場合は、`worker/wrangler.toml` の `ALLOWED_ORIGINS` を書き換えます（独自ドメインやフォークの場合）。

### 3. デプロイする

`main` に push するか、**Actions** タブで **Deploy** ワークフローを選び **Run workflow** を押します。
ワークフロー（`.github/workflows/deploy.yml`）は次の順に進みます。

1. 型チェックとテスト
2. 中継のデプロイ（シークレットがある場合のみ）→ `https://sky-radar-relay.<サブドメイン>.workers.dev`
3. 中継の URL を埋め込んでビルド（`VITE_RELAY_URL`）
4. GitHub Pages へ公開 → **https://tsun3.github.io/sky-radar/**

`https://sky-radar-relay.<サブドメイン>.workers.dev/health` が `{"ok":true,…}` を返せば、中継は動いています。

中継を手動でデプロイした場合（`cd worker && npx wrangler deploy`）や、別の場所に置いた場合も使えます。**Settings → Secrets and variables → Actions → Variables** に `RELAY_URL` を登録すると、ビルドでその URL が使われます。アプリの設定画面からも中継 URL を入力できます。

### 4. iPhone のホーム画面に追加する

1. Safari で https://tsun3.github.io/sky-radar/ を開きます。
2. 共有ボタン → **ホーム画面に追加** を選びます。
3. ホーム画面のアイコンから起動すると、全画面で開きます。
4. 初回は位置情報の利用を求められます。右上のコンパス連動ボタンを初めて押したときは、「動作と方向」へのアクセスも求められます。

## 制約と注意

- ADS-B などを発信していない機体は表示されません（軍用機の多くや一部の小型機）。
- 位置は数秒〜数十秒遅れることがあります。MLAT の位置は誤差が大きめです。
- 無料 API には IP アドレスごとの利用制限があります。中継（Cloudflare）の出口 IP は他の利用者と共有される場合があり、制限に当たると自動で次のデータ元に切り替えます。
- 1 回に取得する範囲は最大 250 nm（約 460 km）です。
- 背景地図を表示している間は、地図データの通信が発生します（例：羽田周辺を 20 km で表示したときの初回は約 450 KB）。一度読み込んだ場所は、ブラウザのキャッシュから表示します。
- OpenFreeMap は無保証の無料サービスです。地図を読み込めないときは、地図なしでレーダーを表示します。
- 地図はメルカトル図法のため、距離リングとのずれが 200 km の範囲で最大 1% 程度（1〜2 ピクセル）あります。
- 画面が見えていない間（他のアプリの使用中やロック中）は取得を止めます。
- コンパスの精度は端末の状態や近くの磁性体に左右されます。iPhone の方位は磁北基準のため、初期設定で偏角を補正しています（設定で切り替え可）。
- オフライン表示（Service Worker）にはまだ対応していません。

## 今後の予定

- **フェーズ3**：マップモード（自由に移動・拡大できる地図、機種別アイコン、高度の色分け、検索、追跡）
- **フェーズ4**：
  - 便名・経路と写真（adsbdb）
  - 接近アラート
  - 目撃ログ（CSV 書き出し）
  - 画面のスリープ防止
  - 15 分リプレイ

## 構成

```
src/
  app.ts      画面全体の配線（状態、フレームループ）
  data/       取得（フェイルオーバー、レート制御）、正規化、航跡、分類、デモ
  geo/        距離・方角・見上げ角、最接近、磁気偏角、投影
  map/        背景地図（MapLibre の遅延読み込み、レーダー用スタイル、地図の追従）
  radar/      レーダー描画（Canvas 2 層）、ラベル配置、目盛り、ピンチ操作
  ui/         上部バー、四隅の計器、フィルター、ターゲットカード、設定シート
  i18n/       日本語・英語の辞書、数値と単位の書式
  sensors/    GPS、コンパス
worker/       Cloudflare Worker（CORS 中継）
tests/        Vitest
```

## クレジット

- 機体データ：adsb.fi、adsb.lol（ODbL）、ADS-B Exchange
- 地図データ：OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors（ODbL）
- 地図ライブラリ：MapLibre GL JS（BSD 3-Clause）
- 磁気偏角：World Magnetic Model 2025（geomagnetism パッケージ）
- フォント：Chakra Petch、Noto Sans JP（SIL Open Font License）
