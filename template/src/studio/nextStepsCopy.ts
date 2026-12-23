import type { Locale } from '../i18n'

interface NextStepsCopy {
  account: string
  sandbox: string
  media: string
  open: string
  manualCopy: string
  buildingBadge: string
  buildingNotice: string
  manualSummary: string
  manualPrompt: string
  legacyManualPrompt: string
  prompts: readonly [string, string, string]
}

export const nextStepsCopy: Record<Locale, NextStepsCopy> = {
  en: {
    account: 'Account', sandbox: 'Sandbox setup', media: 'Media setup',
    open: 'In your project, open', manualCopy: 'Select the text and copy it manually.',
    buildingBadge: 'Starter placeholder',
    buildingNotice: 'This is still the starter placeholder — replace it with your product and refresh to see it.',
    manualSummary: 'Not using a coding agent? Show a prompt you can copy',
    manualPrompt: 'Replace src/routes/index.tsx with the first real interactive screen for my product, clear legal page placeholders, and run pnpm run first-draft:check.',
    legacyManualPrompt: 'Replace src/routes/index.tsx with the first real interactive screen for my product and clear legal page placeholders.',
    prompts: [
      'Build my homepage around [what my product does] and help visitors [take the first step].',
      'Rename the product to [name], use [color] as the primary color, and replace the sample copy.',
      'List the accounts and costs I need to plan for before launch. Do not deploy yet.',
    ],
  },
  zh: {
    account: '我的账户', sandbox: '沙箱设置', media: '媒体设置',
    open: '在项目中打开', manualCopy: '请选中文字，手动复制。',
    buildingBadge: '占位页面',
    buildingNotice: '这里还是占位页，换成你的产品后刷新就能看到。',
    manualSummary: '没有使用编程 Agent？展开查看一句可用指令',
    manualPrompt: '请把 src/routes/index.tsx 换成我产品的第一个真实核心交互界面，清掉法律页里的方括号占位，并运行 pnpm run first-draft:check。',
    legacyManualPrompt: '请把 src/routes/index.tsx 换成我产品的第一个真实核心交互界面，并清掉法律页里的方括号占位。',
    prompts: [
      '把首页换成我的产品，介绍〔产品做什么〕，引导用户〔第一步做什么〕。',
      '把品牌名改成〔名字〕，主色改成〔颜色〕，并替换示例文案。',
      '列出上线前要准备的账号和费用，先不要部署。',
    ],
  },
  ja: {
    account: 'アカウント', sandbox: 'サンドボックス設定', media: 'メディア設定',
    open: 'プロジェクト内で開くファイル', manualCopy: '文章を選択して手動でコピーしてください。',
    buildingBadge: '仮ページ',
    buildingNotice: 'ここはまだプレースホルダーです。あなたの製品画面に置き換えて再読み込みすると表示されます。',
    manualSummary: 'コーディング Agent を使っていない場合：コピーできる指示を表示',
    manualPrompt: 'src/routes/index.tsx を製品の最初の実用画面に置き換え、法務ページのプレースホルダーを更新して pnpm run first-draft:check を実行してください。',
    legacyManualPrompt: 'src/routes/index.tsx を製品の最初の実用画面に置き換え、法務ページのプレースホルダーを更新してください。',
    prompts: [
      'トップページで［製品の機能］を紹介し、訪問者を［最初の操作］に案内してください。',
      'ブランド名を［名前］、メインカラーを［色］に変更し、サンプルの文言を差し替えてください。',
      '公開前に必要なアカウントと費用を一覧にしてください。まだデプロイしないでください。',
    ],
  },
  ko: {
    account: '내 계정', sandbox: '샌드박스 설정', media: '미디어 설정',
    open: '프로젝트에서 열 파일', manualCopy: '텍스트를 선택해 직접 복사하세요.',
    buildingBadge: '임시 페이지',
    buildingNotice: '여기는 아직 자리표시자 페이지입니다. 내 제품 화면으로 교체한 뒤 새로고침하면 바로 볼 수 있습니다.',
    manualSummary: '코딩 Agent를 쓰지 않으시나요? 복사할 수 있는 지시문 보기',
    manualPrompt: 'src/routes/index.tsx를 내 제품의 첫 번째 실제 기능 화면으로 교체하고, 법률 페이지 자리표시자를 정리한 뒤 pnpm run first-draft:check를 실행해 줘.',
    legacyManualPrompt: 'src/routes/index.tsx를 내 제품의 첫 번째 실제 기능 화면으로 교체하고, 법률 페이지 자리표시자를 정리해 줘.',
    prompts: [
      '홈페이지에서 [제품의 기능]을 소개하고 사용자가 [첫 단계]를 진행하도록 안내해 줘.',
      '브랜드 이름을 [이름]으로, 기본 색상을 [색상]으로 바꾸고 예시 문구를 교체해 줘.',
      '출시 전에 필요한 계정과 비용을 정리해 줘. 아직 배포하지 마.',
    ],
  },
  de: {
    account: 'Mein Konto', sandbox: 'Sandbox einrichten', media: 'Medien einrichten',
    open: 'Im Projekt öffnen', manualCopy: 'Markiere den Text und kopiere ihn manuell.',
    buildingBadge: 'Platzhalterseite',
    buildingNotice: 'Dies ist noch die Platzhalterseite — ersetze sie durch dein Produkt und lade die Seite neu.',
    manualSummary: 'Kein Coding-Agent aktiv? Kopierbare Anweisung einblenden',
    manualPrompt: 'Ersetze src/routes/index.tsx durch die erste echte interaktive Oberfläche meines Produkts, bereinige Platzhalter auf den Rechtsseiten und führe pnpm run first-draft:check aus.',
    legacyManualPrompt: 'Ersetze src/routes/index.tsx durch die erste echte interaktive Oberfläche meines Produkts und bereinige Platzhalter auf den Rechtsseiten.',
    prompts: [
      'Erstelle eine Startseite, die [mein Produkt] erklärt und Besucher zu [ihrem ersten Schritt] führt.',
      'Ändere den Markennamen in [Name], setze [Farbe] als Hauptfarbe und ersetze die Beispieltexte.',
      'Liste alle nötigen Konten und Kosten für den Start auf. Veröffentliche noch nichts.',
    ],
  },
  fr: {
    account: 'Mon compte', sandbox: 'Configurer le bac à sable', media: 'Configurer les médias',
    open: 'À ouvrir dans le projet', manualCopy: 'Sélectionnez le texte et copiez-le manuellement.',
    buildingBadge: 'Page d’attente',
    buildingNotice: 'Ceci est encore la page d’attente — remplacez-la par votre produit puis actualisez la page.',
    manualSummary: 'Vous n’utilisez pas d’agent de code ? Afficher une instruction à copier',
    manualPrompt: 'Remplace src/routes/index.tsx par le premier écran interactif réel de mon produit, nettoie les champs entre crochets des pages légales et lance pnpm run first-draft:check.',
    legacyManualPrompt: 'Remplace src/routes/index.tsx par le premier écran interactif réel de mon produit et nettoie les champs entre crochets des pages légales.',
    prompts: [
      'Crée une page d’accueil qui explique [le rôle du produit] et guide les visiteurs vers [la première action].',
      'Renomme la marque [nom], utilise [couleur] comme couleur principale et remplace les textes d’exemple.',
      'Liste les comptes et les frais à prévoir avant le lancement. Ne déploie rien pour le moment.',
    ],
  },
  es: {
    account: 'Mi cuenta', sandbox: 'Configurar el entorno aislado', media: 'Configurar los medios',
    open: 'Abre este archivo en el proyecto', manualCopy: 'Selecciona el texto y cópialo manualmente.',
    buildingBadge: 'Página de inicio provisional',
    buildingNotice: 'Esta es todavía la página provisional; sustitúyela por tu producto y recarga para verla.',
    manualSummary: '¿No usas un agente de código? Ver una instrucción para copiar',
    manualPrompt: 'Reemplaza src/routes/index.tsx por la primera pantalla interactiva real de mi producto, limpia los marcadores de las páginas legales y ejecuta pnpm run first-draft:check.',
    legacyManualPrompt: 'Reemplaza src/routes/index.tsx por la primera pantalla interactiva real de mi producto y limpia los marcadores de las páginas legales.',
    prompts: [
      'Crea una página de inicio que explique [qué hace mi producto] y guíe al usuario hacia [el primer paso].',
      'Cambia el nombre de la marca a [nombre], usa [color] como color principal y sustituye los textos de ejemplo.',
      'Enumera las cuentas y los gastos necesarios para el lanzamiento. Todavía no hagas el despliegue.',
    ],
  },
  pt: {
    account: 'A minha conta', sandbox: 'Configurar a sandbox', media: 'Configurar multimédia',
    open: 'Abra este ficheiro no projeto', manualCopy: 'Selecione o texto e copie-o manualmente.',
    buildingBadge: 'Página provisória',
    buildingNotice: 'Esta ainda é a página provisória — substitua-a pelo seu produto e atualize para a ver.',
    manualSummary: 'Não estás a usar um agente de código? Mostrar uma instrução para copiar',
    manualPrompt: 'Substitui src/routes/index.tsx pelo primeiro ecrã interativo real do meu produto, limpa os espaços reservados das páginas legais e executa pnpm run first-draft:check.',
    legacyManualPrompt: 'Substitui src/routes/index.tsx pelo primeiro ecrã interativo real do meu produto e limpa os espaços reservados das páginas legais.',
    prompts: [
      'Cria uma página inicial que explique [o que o produto faz] e oriente os visitantes para [o primeiro passo].',
      'Altera o nome da marca para [nome], usa [cor] como cor principal e substitui os textos de exemplo.',
      'Lista as contas e os custos previstos para o lançamento. Ainda não publiques o projeto.',
    ],
  },
}
