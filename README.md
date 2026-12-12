# Ciclo de Estudos para Concursos

Aplicativo web **100% estático** (HTML, CSS e JavaScript puro) para acompanhar seus estudos para concursos, pronto para funcionar localmente ou publicado gratuitamente no **GitHub Pages**.

Todos os dados ficam salvos localmente no `localStorage` do navegador (com **exportação e importação em JSON**) e podem ser **sincronizados na nuvem gratuitamente via Firebase** (Login Google ou E-mail/Senha + Cloud Firestore) entre celular e computador.

## Funcionalidades

- **Ciclo de estudos**: matérias em ordem com meta de horas por volta, barra de progresso e destaque da próxima matéria a estudar (a primeira, na ordem, que ainda não bateu a meta) junto com a próxima aula dela. Toque numa matéria para registrar estudo dela. O botão **Editar** mostra as opções de reordenar, editar meta e remover; **Fechar volta** arquiva a volta no histórico.
- **Registrar estudo**: manual (matéria, tempo em `1:30`, `1,5`, `45m` ou atalhos `+30m`, `+1h`, data e observação) ou pelo cronômetro persistente. Um registro com data anterior ao início da volta atual entra na volta a que a data pertence.
- **Aulas (CSV)**: importação no formato do curso (veja abaixo), filtros por matéria, por concurso (`serve_para`) e opção de ocultar estudadas. Reimportar o CSV mantém as aulas já marcadas. **Exportar** gera o mesmo formato com a coluna `estudada` atualizada.
- **Resumo**: horas da volta, sequência de dias, gráficos de horas por matéria e por semana e histórico de voltas.
- **Perfis de ciclo**: ciclos separados (ex.: `SEFAZ-DF` e `Pós-edital`), cada um com seu histórico.
- **Proteção dos dados**: cópia automática diária no navegador e antes de qualquer operação que substitui dados (importar backup, substituir ou limpar aulas, excluir perfil, juntar com a nuvem). As cópias ficam em **Opções > Cópias automáticas** e podem ser restauradas. Importar um backup JSON pede confirmação mostrando o que tem no arquivo e o que tem hoje. Se o conteúdo salvo no navegador ficar ilegível, o original é preservado numa chave separada e a cópia mais recente é restaurada.
- **Exportações**: backup completo em JSON e registros em CSV (`;` e vírgula decimal, prontos para o Google Sheets em português).
- **Nuvem (Firebase, opcional)**: login Google ou e-mail e senha, com sincronização entre celular e computador. A sincronização **junta** os dados dos aparelhos (registros feitos offline em dois aparelhos não se perdem, e exclusões são respeitadas).
- **Visual**: mobile first, barra de navegação inferior no celular, tema claro e escuro.

## Formato do CSV de Aulas

Formato completo (vírgula ou ponto e vírgula como separador, UTF-8):

```csv
ordem_geral,materia_ciclo,ordem_na_materia,materia_curso,aula,topico,serve_para,estudada
1,Português,1,Português,Aula 09,Compreensão e interpretação de textos,"SEFAZ-DF, Bacen, ANPD",false
2,Português,2,Português,Aula 04,Estrutura morfossintática do período,"SEFAZ-DF, Bacen, ANPD",false
115,Direito Tributário,1,Direito Tributário,Aula 00,Conceito de tributos,SEFAZ-DF,true
```

- `materia_ciclo` liga a aula à matéria do ciclo (o nome precisa ser igual ao da matéria; acentos e maiúsculas não importam).
- A ordem segue `ordem_geral`; sem ela, segue a ordem das matérias no arquivo e `ordem_na_materia`.
- `estudada` aceita `true/false`, `sim/não`, `1/0` ou `x`.
- `serve_para` vira etiquetas e filtro.
- `materia_curso` aparece como etiqueta quando é diferente da matéria do ciclo.

O formato simples antigo também funciona:

```csv
matéria;aula;tópico
Língua Portuguesa;Aula 01;Interpretação de textos e tipologias
```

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
   - Na aba **Settings → Authorized domains**, adicione o domínio onde o app for publicado (por exemplo `SEU-USUARIO.github.io` ou `SEU-APP.netlify.app`). Sem isso, o login falha no site publicado.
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
│   ├── storage.js         # localStorage, cópias automáticas, junção para a nuvem
│   ├── firebase-config.js # Credenciais públicas do seu projeto Firebase
│   ├── cloud.js           # Autenticação Firebase e sincronização Cloud Firestore
│   ├── csv.js             # Importação e exportação de CSV (aulas e registros)
│   ├── charts.js          # Cálculo de sequências (streak) e gráficos SVG
│   ├── timer.js           # Cronômetro persistente baseado em timestamp
│   └── app.js             # Controlador principal e renderização da interface
└── README.md              # Documentação e guia de publicação no GitHub Pages e Firebase
```
