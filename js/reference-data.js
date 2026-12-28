// Offline Quick-Reference Guides synthesized from:
//  - Desvendando a Língua Japonesa (Luiz Rafael)
//  - やさしい日本語 — Curso de Japonês (NHK World Radio Japan / Akane Tokunaga)
//  - Guia de Estudo da Língua Japonesa e Vida Cotidiana (Bunkacho / Bonjinsha)

export const REFERENCE_GUIDES = [
  {
    id: 'particles',
    title: 'Partículas pelo uso',
    intro: 'Em vez de decorar uma tradução única em português, associe cada partícula ao papel dela junto ao verbo (Desvendando + NHK + Bunkacho).',
    entries: [
      {
        label: 'は (wa) vs. が (ga)',
        rule: 'は apresenta o tópico conhecido ("quanto a X"); が destaca quem faz a ação, informação nova, existência e gostos/habilidades.',
        jp: '{山田|やまだ}さんは{行|い}きます。／ {山田|やまだ}さんが{行|い}きます。',
        reading: 'やまださんはいきます。 / やまださんがいきます。',
        pt: 'Quanto ao Sr. Yamada, ele vai. / É o Sr. Yamada quem vai.',
        tip: 'Use が com あります・います, {好|す}き, わかる, できる, {欲|ほ}しい e perguntas como だれが / なにが.'
      },
      {
        label: 'に por verbo (aprenda pelo uso)',
        rule: 'Não tente achar uma única tradução para に: guarde o bloco [lugar/alvo] に + verbo.',
        jp: 'バスに{乗|の}ります。コンビニに{入|はい}ります。ノートに{書|か}きます。',
        reading: 'ばすにのります。こんびににはいります。のーとにかきます。',
        pt: 'Pego o ônibus. Entro na loja de conveniência. Escrevo no caderno.',
        tip: 'Com あります e います, o local de existência leva sempre に ({鍵|かぎ}がテーブルにあります).'
      },
      {
        label: 'で (meio e local da ação)',
        rule: 'Indica o local onde uma ação ativa ocorre ou o meio/ferramenta/transporte usado.',
        jp: '{駅|えき}で{友達|ともだち}を{待|ま}ちます。はしですしを{食|た}べます。',
        reading: 'えきでともだちをまちます。はしですしをたべます。',
        pt: 'Espero o amigo na estação. Como sushi com hashi.',
        tip: 'Pergunte "onde acontece a ação?" ou "com o que a ação é feita?" — se for sim, use で.'
      },
      {
        label: 'へ (e) — direção',
        rule: 'Escreve-se へ, mas lê-se sempre "e". Indica o sentido ou direção do movimento.',
        jp: '{日本|にほん}へ{行|い}きます。',
        reading: 'にほんへいきます。',
        pt: 'Vou para o Japão.',
        tip: 'Em quase todo verbo de movimento, へ e に podem se alternar; へ enfatiza mais o rumo.'
      },
      {
        label: 'を (o) — objeto e travessia',
        rule: 'Marca o objeto do verbo ("o quê?") e também o veículo/lugar de onde se sai ou que se atravessa.',
        jp: '{電車|でんしゃ}に{乗|の}ります。{電車|でんしゃ}を{降|お}ります。',
        reading: 'でんしゃにのります。でんしゃをおります。',
        pt: 'Embarco no trem. Desço do trem.',
        tip: 'Contraste clássico do Bunkacho: 乗る/乗り換える usam に, mas 降りる usa を!'
      },
      {
        label: 'の (posse invertida)',
        rule: 'Conecta dois substantivos: o que vem DEPOIS pertence ou especifica o que vem ANTES.',
        jp: 'わたしの{車|くるま}のタイヤ',
        reading: 'わたしのくるまのたいや',
        pt: 'O pneu do meu carro.',
        tip: 'Leia de trás para frente ao traduzir para o português.'
      },
      {
        label: 'と vs. や (ligar substantivos)',
        rule: 'と lista todos os itens ("e"); や cita exemplos abertos deixando outros implícitos ("e etc.").',
        jp: '{本|ほん}とノート ／ {車|くるま}やトラックなど',
        reading: 'ほんとのーと / くるまやとらっくなど',
        pt: 'Livro e caderno (só esses) / carros, caminhões, etc.',
        tip: 'Use と e や apenas para ligar substantivos — nunca para ligar adjetivos ou frases.'
      },
      {
        label: 'から・まで e も',
        rule: 'から marca o ponto de partida, まで marca o limite final; も substitui は/が com ideia de "também".',
        jp: '{仕事|しごと}は9{時|じ}から17{時|じ}までです。{私|わたし}も{行|い}きます。',
        reading: 'しごとはくじからじゅうしちじまでです。わたしもいきます。',
        pt: 'O trabalho é das 9h às 17h. Eu também vou.',
        tip: 'も nunca fica sozinho na frase — precisa acompanhar uma palavra (ex.: わたしも!).'
      }
    ]
  },
  {
    id: 'pronunciation',
    title: 'Pronúncia, Kana & Kanji 80/20',
    intro: 'Sons que costumam confundir brasileiros e os fundamentos de escrita que destravam a leitura real.',
    entries: [
      {
        label: 'Vogais longas (おう / えい / ー)',
        rule: 'No Hiragana, おう soa "ôô" e えい soa "êê"; no Katakana, ー dobra a vogal anterior. A duração muda o significado!',
        jp: '{許可証|きょかしょう} ／ {教科書|きょうかしょ}',
        reading: 'きょかしょう / きょうかしょ',
        pt: 'Autorização (permissão) / Livro didático',
        tip: 'Exemplo real do Bunkacho: pronunciar curto vs. longo troca completamente a palavra.'
      },
      {
        label: 'っ pequeno (Sokuon)',
        rule: 'Cria uma pausa de 1 tempo antes da consoante seguinte — no teclado IME, duplique a consoante.',
        jp: '{学校|がっこう}・{雑誌|ざっし}・きっぷ',
        reading: 'がっこう・ざっし・きっぷ',
        pt: 'Escola · Revista · Bilhete',
        tip: 'Digite gakkou, zasshi, kippu. Sem essa pausa, o som muda para outra palavra.'
      },
      {
        label: 'Assimilação do ん',
        rule: 'O som de ん muda conforme a letra seguinte: "m" antes de b/p/m, "n" antes de t/d/n e "ng" antes de k/g.',
        jp: 'こんばんは・えんぴつ・しんぶん',
        reading: 'こんばんは・えんぴつ・しんぶん',
        pt: 'Boa noite · Lápis · Jornal',
        tip: 'Nenhuma palavra nativa japonesa começa com ん; dê sempre um tempo completo para ele.'
      },
      {
        label: 'Vogais surdas (無声化)',
        rule: 'Na fala natural, "i" e "u" entre consoantes surdas ou no fim de です/ます quase desaparecem.',
        jp: 'すきです。{学生|がくせい}です。',
        reading: 'すきです。がくせいです。',
        pt: 'Eu gosto. Sou estudante.',
        tip: 'Soa próximo de "s-ki des" e "gak-sei des", sem arrastar o "u".'
      },
      {
        label: 'お/を e regra de 95% (ず/づ · じ/ぢ)',
        rule: 'お e を têm som "o" (を é só partícula). Em cerca de 95% das palavras usam-se ず e じ.',
        jp: '{本|ほん}を{買|か}います。',
        reading: 'ほんをかいます。',
        pt: 'Compro um livro.',
        tip: 'Aprenda as poucas exceções com づ/ぢ (como つづく) pela leitura.'
      },
      {
        label: '110番 (ひゃくとおばん) vs. 119番',
        rule: 'O telefone da polícia no Japão usa a leitura nativa とお para "10" — nunca "hyakujūban".',
        jp: '110{番|ばん}・119{番|ばん}',
        reading: 'ひゃくとおばん・ひゃくじゅうきゅうばん',
        pt: 'Polícia (110) · Bombeiros e Ambulância (119)',
        tip: 'Emergência real do Bunkacho: grave os dois números no celular antes de viajar.'
      },
      {
        label: 'Kanji 80/20: On, Kun, Jukugo e Radicais',
        rule: 'Cerca de 20% dos 2.136 kanji de uso diário (~450) cobrem ~80% dos textos reais.',
        jp: '{空|そら}（kun）vs. {空港|くうこう}（on・熟語）',
        reading: 'そら / くうこう',
        pt: 'Céu (nativo) vs. Aeroporto (composto sino-japonês)',
        tip: 'Jukugo = palavras com 2+ kanji (quase metade do vocabulário). Use radicais como pistas de sentido.'
      }
    ]
  },
  {
    id: 'adjectives_counters',
    title: 'Adjetivos (い vs. な) & Contadores',
    intro: 'Matriz prática inspirada no Apêndice da NHK World, Bunkacho e Desvendando a Língua Japonesa.',
    entries: [
      {
        label: 'Adjetivos い (padrão)',
        rule: 'Troque o い final: negativo くない · passado かった · pass. neg. くなかった · ligar くて · advérbio く.',
        jp: '{大|おお}きい → {大|おお}きくない → {大|おお}きかった → {大|おお}きくて',
        reading: 'おおきい → おおきくない → おおきかった → おおきくて',
        pt: 'Grande → não é grande → era grande → grande e...',
        tip: 'Antes de substantivo, vem direto: {早|はや}い{車|くるま} (carro rápido).'
      },
      {
        label: 'Adjetivo い irregular: いい',
        rule: 'いい (bom) troca sempre o radical para よ antes de conjugar.',
        jp: 'いい → よくない → よかった → よくて',
        reading: 'いい → よくない → よかった → よくて',
        pt: 'Bom → não é bom → foi bom → bom e...',
        tip: 'Nunca diga いくない nem いかった!'
      },
      {
        label: 'Adjetivos な (e armadilhas em い)',
        rule: 'Usam な antes de substantivo e conjugam como nomes (じゃない / だった / じゃなかった / で / に).',
        jp: 'きれいな{人|ひと}・{有名|ゆうめい}な{店|みせ}・{静|しず}かでした',
        reading: 'きれいなひと・ゆうめいなみせ・しずかでした',
        pt: 'Pessoa bonita · Loja famosa · Estava silencioso',
        tip: 'Cuidado: きれい e {有名|ゆうめい} terminam em som "i", mas são adjetivos な!'
      },
      {
        label: 'Contador geral 〜つ (1 a 10)',
        rule: 'Resolve quase qualquer objeto contado (bolos, pratos, itens na loja).',
        jp: 'ひとつ・ふたつ・みっつ・よっつ・いつつ',
        reading: 'ひとつ・ふたつ・みっつ・よっつ・いつつ',
        pt: '1, 2, 3, 4, 5 (unidades)',
        tip: '6 むっつ · 7 ななつ · 8 やっつ · 9 ここのつ · 10 とお.'
      },
      {
        label: 'Números com mutação fonética (i-enes)',
        rule: 'Centenas e milhares mudam o som em 300, 600, 800, 3.000 e 8.000.',
        jp: '300・600・800・3000・8000',
        reading: 'さんびゃく・ろっぴゃく・はっぴゃく・さんぜん・はっせん',
        pt: '300 · 600 · 800 · 3.000 · 8.000',
        tip: '10.000 é {一万|いちまん} (base dos preços em ienes no Japão).'
      },
      {
        label: 'Minutos (〜分) e Andares (〜階)',
        rule: '1, 3, 6, 8 e 10 minutos usam ぷん; demais usam ふん. Andares mudam em 1º (いっかい) e 3º (さんがい).',
        jp: '1{分|ぷん}・2{分|ふん}・10{分|ぷん} ／ 1{階|かい}・3{階|かい}',
        reading: 'いっぷん・にふん・じゅっぷん / いっかい・さんがい',
        pt: '1 min · 2 min · 10 min / 1º andar · 3º andar',
        tip: 'Horas irregulares: 4時 よじ · 7時 しちじ · 9時 くじ.'
      },
      {
        label: 'Pessoas (〜人) e Verbos de vestir',
        rule: '1 e 2 pessoas são nativos (ひとり/ふたり) e 4 é よにん. Roupas de cima usam 着る; de baixo/pés usam はく.',
        jp: '{二人|ふたり}です。ズボンをはきます。',
        reading: 'ふたりです。ずぼんをはきます。',
        pt: 'Mesa para dois. Visto/coloco a calça.',
        tip: 'スーツを{着|き}ます (vestir terno/camisa) vs. {靴|くつ}をはきます (calçar sapatos).'
      }
    ]
  },
  {
    id: 'onomatopoeia',
    title: 'Onomatopeias (擬声・擬音・擬態)',
    intro: 'As 3 famílias (Desvendando) com as expressões do dia a dia da NHK World (Onomatopeia do Dia).',
    entries: [
      {
        label: 'As 3 categorias',
        rule: '擬声語 (Giseigo): vozes/animais · 擬音語 (Giongo): sons físicos/natureza · 擬態語 (Gitaigo): estados, sensações e modos.',
        jp: 'わんわん（声）・ざあざあ（音）・にこにこ（態）',
        reading: 'わんわん・ざあざあ・にこにこ',
        pt: 'Latido (giseigo) · Chuva forte (giongo) · Sorriso (gitaigo)',
        tip: 'No japonês, elas entram na própria fala como advérbios ou verbos (+ する).'
      },
      {
        label: 'Emoções e ritmo',
        rule: 'Usadas o tempo todo para expressar energia, pressa ou alívio.',
        jp: 'わくわく・どきどき・ぎりぎり・ぷんぷん・のんびり・すっきり',
        reading: 'わくわく・どきどき・ぎりぎり・ぷんぷん・のんびり・すっきり',
        pt: 'Empolgado · Coração acelerado · Em cima da hora · Zangado · Sem pressa · Revigorado',
        tip: 'ぺらぺら = falar um idioma com fluência; すらすら = ler/falar sem engasgar.'
      },
      {
        label: 'Saúde e corpo (útil na farmácia!)',
        rule: 'Explicar dor ou desconforto com onomatopeia ajuda médicos e farmacêuticos na hora.',
        jp: '{頭|あたま}がずきずきします。こんこん・ふらふら・むかむか',
        reading: 'あたまがずきずきします。こんこん・ふらふら・むかむか',
        pt: 'Cabeça latejando · Tosse leve · Tontura/bambo · Enjoo/náusea',
        tip: 'のどがイガイガする = garganta arranhando.'
      },
      {
        label: 'Fome, cansaço e comida',
        rule: 'Expressões clássicas de restaurante e fim de expediente.',
        jp: 'ぺこぺこ・くたくた・あっさり・こってり・ふわふわ',
        reading: 'ぺこぺこ・くたくた・あっさり・こってり・ふわふわ',
        pt: 'Faminto · Exausto · Sabor leve · Sabor encorpado · Macio e fofo',
        tip: 'ズズズー = som culturalmente aceito ao sorver lámen ou soba quente.'
      },
      {
        label: 'Clima, limpeza e cotidiano',
        rule: 'Descrições sensoriais muito comuns em conversas e mangás.',
        jp: 'ざあざあ・しとしと・ごろごろ・ぴかぴか・とんとん',
        reading: 'ざあざあ・しとしと・ごろごろ・ぴかぴか・とんとん',
        pt: 'Chuva forte · Chuva fina · Trovão · Brilhando de limpo · Batida na porta/escada',
        tip: 'ごろごろ também significa ficar à toa descansando em casa!'
      }
    ]
  },
  {
    id: 'civic_survival',
    title: 'Sobrevivência Cívica & Aprendiz Ativo',
    intro: 'O kit essencial do Bunkacho (atualizado para a lei japonesa atual) + frases para aprender conversando com nativos.',
    entries: [
      {
        label: 'Aprender conversando (perguntas-chave)',
        rule: 'Transforme qualquer placa, amigo ou atendente em aula viva.',
        jp: 'この{字|じ}は{何|なん}て{読|よ}むんですか。{漢字|かんじ}でどう{書|か}くんですか。',
        reading: 'このじはなんてよむんですか。かんじでどうかくんですか。',
        pt: 'Como se lê esta letra? Como se escreve em kanji?',
        tip: 'Complete com 「〜」ってどういう{意味|いみ}ですか e この{言|い}い{方|かた}でいいですか.'
      },
      {
        label: 'Pedir ritmo e exemplo',
        rule: 'Mantenha a conversa fluindo quando o nativo falar rápido demais.',
        jp: 'もう{一度|いちど}お{願|ねが}いします。ゆっくりお{願|ねが}いします。',
        reading: 'もういちどおねがいします。ゆっくりおねがいします。',
        pt: 'Mais uma vez, por favor. Mais devagar, por favor.',
        tip: 'Pergunte também: {書|か}きことばですか、{話|はな}しことばですか (é escrito ou falado?).'
      },
      {
        label: 'Prefeitura e documentos (atualizado)',
        rule: 'Desde 2012, o antigo registro de estrangeiro foi substituído pelo Cartão de Residência (在留カード) e 住民登録.',
        jp: 'どうすればいいですか。{在留|ざいりゅう}カードと{保険証|ほけんしょう}があります。',
        reading: 'どうすればいいですか。ざいりゅうかーどとほけんしょうがあります。',
        pt: 'Como devo proceder? Tenho o cartão de residência e o cartão do seguro.',
        tip: 'Com 保険証, a consulta médica tem 30% de coparticipação; a receita (処方箋) é retirada em farmácia separada.'
      },
      {
        label: 'Emergência e Terremoto',
        rule: '110 (ひゃくとおばん) = Polícia · 119 = Bombeiros/Ambulância · 171 = recados de desastre.',
        jp: '{火事|かじ}ですか、{救急|きゅうきゅう}ですか。{落|お}ち{着|つ}いてください。{助|たす}けてください。',
        reading: 'かじですか、きゅうきゅうですか。おちついてください。たすけてください。',
        pt: 'É incêndio ou ambulância? Mantenha a calma. Por favor, me ajude!',
        tip: 'Em tremores: proteja-se sob a mesa, apague o fogo, feche a válvula de gás e não use elevadores.'
      },
      {
        label: 'Restrição alimentar e saúde',
        rule: 'Avise alergias usando a forma potencial negativa e descreva sintomas com clareza.',
        jp: 'これは{食|た}べられません。{熱|ねつ}があります。',
        reading: 'これはたべられません。ねつがあります。',
        pt: 'Não posso comer isto. Estou com febre.',
        tip: 'Na primeira consulta médica, diga {初|はじ}めて (é a primeira vez) e {日本語|にほんご}がわかりません se precisar.'
      },
      {
        label: 'Escola dos filhos e vizinhança',
        rule: 'Scripts diretos para avisar falta por telefone e lidar com comunicados escolares (プリント).',
        jp: '{今日|きょう}、{休|やす}みます。お{大事|だいじ}に。',
        reading: 'きょう、やすみます。おだいじに。',
        pt: 'Hoje vai faltar (à escola). Melhoras!',
        tip: 'Se não entender um aviso impresso, escreva よくわかりません no papel e devolva ao professor. Na vizinhança, respeite o 回覧板 e a separação do lixo (分別).'
      },
      {
        label: 'Recusa suave e modéstia cultural',
        rule: 'Evite "não" seco: deixe a frase suspensa com ちょっと… e responda elogios com modéstia.',
        jp: '{明日|あした}はちょっと…。いいえ、それほどでも。',
        reading: 'あしたはちょっと…。いいえ、それほどでも。',
        pt: 'Amanhã fica meio complicado... / Não, nem tanto.',
        tip: 'Em pedidos de ajuda, comece com 〜たいんですが… para soar educado e colaborativo.'
      }
    ]
  }
];
