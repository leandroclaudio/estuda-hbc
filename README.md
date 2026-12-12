# Ciclo de Estudos — Concursos

Aplicativo web **100% estático** (HTML, CSS e JavaScript puro) para acompanhar seus estudos para concursos, pronto para funcionar localmente ou publicado gratuitamente no **GitHub Pages**.

Todos os dados ficam salvos localmente no `localStorage` do navegador (com **exportação e importação em JSON**) e podem ser **sincronizados na nuvem gratuitamente via Firebase** (Login Google ou E-mail/Senha + Cloud Firestore) entre celular e computador.

## Funcionalidades

- **Ciclo de Estudos**: lista ordenada de matérias com meta de horas por volta, horas estudadas, barra de progresso e indicação automática da próxima aula. A linha fica **verde** ao bater a meta. Inclui botão **Nova volta** (zera a volta atual e arquiva o resumo no histórico) e edição completa das matérias (adicionar, remover, editar meta e reordenar).
- **Registro Diário e Cronômetro**: formulário rápido com data (padrão hoje), matéria, duração (`1.5`, `1:30`, `45m` ou atalhos `+30m`, `+1h`, etc.) e observação opcional, além de um cronômetro persistente para registrar o tempo automaticamente. Todos os registros podem ser editados ou excluídos.
- **Aulas (CSV)**: importação de planilhas CSV com as colunas `matéria`, `aula` e `tópico` (separador padrão `;`, também compatível com `,`), agrupamento por matéria, marcação de aula estudada e atualização automática da próxima aula no ciclo.
- **Resumo e Gráficos**: total da volta atual, sequência atual e melhor sequência de dias estudados (*streak*), gráficos em SVG puro de horas por matéria e por semana, e histórico das voltas concluídas.
- **Perfis de Ciclo**: crie e alterne entre diferentes ciclos (ex.: `Base Comum` e `Pós-Edital`) preservando todo o histórico de cada um.
- **Sincronização na Nuvem (Firebase opcional)**: conecte sua conta Google ou e-mail/senha para salvar e sincronizar automaticamente via Cloud Firestore entre celular e computador (mantendo o `localStorage` como cache offline).
- **Tema Claro e Escuro + Responsivo**: alternância de tema com persistência e interface adaptada para celular e computador.

## Formato do CSV de Aulas

Use ponto e vírgula (`;`) como separador padrão (codificação UTF-8) com as colunas:

```csv
matéria;aula;tópico
Língua Portuguesa;Aula 01;Interpretação de textos e tipologias
Língua Portuguesa;Aula 02;Morfologia e classes de palavras
Direito Constitucional;Aula 01;Princípios fundamentais e direitos individuais
```

Você também pode baixar um arquivo modelo diretamente na aba **Aulas (CSV)** clicando em **Baixar CSV modelo**.

## Como executar localmente

Como não há build nem dependências, basta abrir o arquivo `index.html` diretamente no navegador ou servir a pasta com qualquer servidor estático:

```bash
python3 -m http.server 8000
```

Depois acesse `http://localhost:8000`.

## Como publicar no GitHub Pages (passo a passo)

1. Crie um repositório no GitHub (por exemplo, `ciclo-estudos`).
2. Envie os arquivos do projeto (`index.html`, `README.md`, pastas `css/` e `js/`) para a branch `main`:
   ```bash
   git init
   git add .
   git commit -m "Versão inicial do Ciclo de Estudos"
   git branch -M main
   git remote add origin https://github.com/SEU-USUARIO/ciclo-estudos.git
   git push -u origin main
   ```
3. No repositório no GitHub, clique na aba **Settings** (Configurações).
4. No menu lateral esquerdo, clique em **Pages**.
5. Em **Build and deployment** → **Source**, mantenha **Deploy from a branch**.
6. Em **Branch**, selecione `main` e a pasta `/ (root)`, depois clique em **Save**.
7. Aguarde cerca de 1 a 2 minutos e recarregue a página **Settings → Pages**: o link público do seu aplicativo aparecerá no topo (no formato `https://SEU-USUARIO.github.io/ciclo-estudos/`).

> **Dica de backup:** sem o Firebase configurado, o `localStorage` fica vinculado ao navegador e ao domínio (ex.: `github.io`). Use **Exportar JSON** regularmente ou configure a sincronização gratuita no Firebase abaixo.

## Como ativar a sincronização na nuvem com Firebase (gratuito)

1. Acesse o [Firebase Console](https://console.firebase.google.com/) e crie um projeto gratuito (**plano Spark**, sem cartão de crédito).
2. No menu lateral, entre em **Build → Authentication**:
   - Clique em **Get started**.
   - Na aba **Sign-in method**, ative **Google** e/ou **E-mail/senha**.
   - Na aba **Settings → Authorized domains**, adicione o domínio onde o app for publicado (por exemplo `SEU-USUARIO.github.io` ou `SEU-APP.netlify.app`).
3. No menu lateral, entre em **Build → Firestore Database**:
   - Clique em **Create database**, escolha a região (ex.: `southamerica-east1`) e inicie em **modo de produção**.
   - Na aba **Rules**, cole exatamente o conteúdo do arquivo [`firestore.rules`](firestore.rules) e clique em **Publish** (isso garante que apenas você consiga ler e gravar os seus próprios dados).
4. Em **Project settings** (ícone de engrenagem) → **Your apps** → clique no ícone Web (`</>`), registre o app e copie o objeto `firebaseConfig`.
5. Cole esse objeto no arquivo `js/firebase-config.js` e faça `git push` para o repositório.
6. Abra o aplicativo e clique em **Entrar** no topo para fazer login com sua conta Google ou e-mail.

## Estrutura de arquivos

```text
├── index.html             # Página única com todas as seções do aplicativo
├── firestore.rules        # Regras de segurança do Firestore por usuário autenticado
├── css/
│   └── styles.css         # Estilos responsivos e temas claro/escuro
├── js/
│   ├── utils.js           # Formatação de horas, datas e validação de entradas
│   ├── storage.js         # Persistência em localStorage, perfis e histórico
│   ├── firebase-config.js # Credenciais públicas do seu projeto Firebase
│   ├── cloud.js           # Autenticação Firebase e sincronização Cloud Firestore
│   ├── csv.js             # Parser CSV (separador ';' e detecção de ',')
│   ├── charts.js          # Cálculo de sequências (streak) e gráficos SVG
│   ├── timer.js           # Cronômetro persistente baseado em timestamp
│   └── app.js             # Controlador principal e renderização da interface
└── README.md              # Documentação e guia de publicação no GitHub Pages e Firebase
```
