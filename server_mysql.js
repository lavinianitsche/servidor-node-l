const path = require('path');
const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bcrypt = require('bcryptjs');

const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('C:/Users/escola/Documents/sleepStreet'));

const connection = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'sleepstreet'
});

connection.connect((err) => {
    if (err) {
        console.error('erro ao conectar ao mysql: ', err.stack);
        return;
    }
    console.log('conectado ao mysql com sucesso!');

    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS alunos(
        id INT AUTO_INCREMENT PRIMARY KEY,
        nome VARCHAR(255) NOT NULL
      )`;
    connection.query(createTableQuery, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });

    const createTableBagagemQuery = `
      CREATE TABLE IF NOT EXISTS itens_bagagem (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nome_item VARCHAR(255) NOT NULL,
        clima VARCHAR(50),
        perfil VARCHAR(50),
        quantidade_por_dia INT DEFAULT 1
      )`;
    connection.query(createTableBagagemQuery, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });

    const createTableEstabelecimento = `
      CREATE TABLE IF NOT EXISTS estabelecimento(
        id_estabelecimento INT AUTO_INCREMENT PRIMARY KEY,
        nome VARCHAR(150) NOT NULL,
        categoria VARCHAR(50) NOT NULL,
        faixa_preco VARCHAR(50) NOT NULL,
        avaliacao_media DECIMAL(3,2),
        latitude DECIMAL(10,8) NOT NULL,
        longitude DECIMAL(11,8) NOT NULL,
        horario_abertura TIME,
        horario_fechamento TIME,
        ativo BOOLEAN
      )`;
    connection.query(createTableEstabelecimento, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });

    const emailAdmin = 'laviair@sleepstreet.com';
    connection.query('SELECT id_usuario FROM usuario WHERE email = ?', [emailAdmin], async (err, rows) => {
        if (err) {
            console.error('Erro ao verificar admin:', err);
            return;
        }
        if (rows.length === 0) {
            const hashAdmin = await bcrypt.hash('adminlaviair04', 12);
            const sqlAdmin = `
                INSERT INTO usuario (nome, email, senha_hash, data_nascimento, maior_idade, tipo_usuario, consentimento_lgpd_geo)
                VALUES (?, ?, ?, ?, 1, 'admin', 0)
            `;
            connection.query(sqlAdmin, ['Administrador LaviAir', emailAdmin, hashAdmin, '1995-01-01'], (errInsert) => {
                if (errInsert) {
                    console.error('Erro ao inserir admin:', errInsert);
                    return;
                }
                console.log('Conta Admin: laviair@sleepstreet.com / adminlaviair04');
            });
        }
    });

    connection.query(`
        CREATE TABLE IF NOT EXISTS checklist_item (
            id_item INT AUTO_INCREMENT PRIMARY KEY,
            id_usuario INT NOT NULL,
            nome_item VARCHAR(120) NOT NULL,
            quantidade INT NOT NULL DEFAULT 1,
            categoria VARCHAR(50) DEFAULT 'geral',
            concluido TINYINT(1) NOT NULL DEFAULT 0
        )
    `);
});

function verificarMaiorIdade(dataNascimento) {
    const hoje = new Date();
    const [ano, mesNasc, dia] = dataNascimento.split('-').map(Number);
    let idade = hoje.getFullYear() - ano;
    const mes = (hoje.getMonth() + 1) - mesNasc;
    if (mes < 0 || (mes === 0 && hoje.getDate() < dia)) {
        idade--;
    }
    return idade >= 18 ? 1 : 0;
}

app.post('/cadastro', async (req, res) => {
    const { nome, email, senha, dataNascimento, emailResponsavel, consentimentoGeo } = req.body;

    if (!nome || !email || !senha || !dataNascimento) {
        return res.status(400).json({ erro: 'preencha todos os campos obrigatórios' });
    }

    try {
        const maiorIdade = verificarMaiorIdade(dataNascimento);
        let idResponsavelLegal = null;

        if (maiorIdade === 0) {
            if (!emailResponsavel) {
                return res.status(400).json({ erro: 'menores de idade necessitam obrigatoriamente do e-mail do responsável legal' });
            }

            const queryBusca = 'select id_usuario from usuario where email = ?';
            connection.query(queryBusca, [emailResponsavel], async (errBusca, resultadosBusca) => {
                if (errBusca) {
                    return res.status(500).json({ erro: 'erro interno ao validar responsável' });
                }
                if (resultadosBusca.length === 0) {
                    return res.status(400).json({ erro: 'e-mail do responsável legal não encontrado no sistema' });
                }

                idResponsavelLegal = resultadosBusca[0].id_usuario;
                await realizarInsercao(idResponsavelLegal);
            });
        } else {
            await realizarInsercao(null);
        }

        async function realizarInsercao(responsavelId) {
            const senhaHasheada = await bcrypt.hash(senha, 12);
            const query = 'insert into usuario (nome, email, senha_hash, data_nascimento, maior_idade, id_responsavel_legal, consentimento_lgpd_geo) values (?, ?, ?, ?, ?, ?, ?)';
            
            connection.query(
                query, 
                [nome, email, senhaHasheada, dataNascimento, maiorIdade, responsavelId, consentimentoGeo ? 1 : 0], 
                (err, result) => {
                    if (err) {
                        console.error("erro do mysql no cadastro:", err);
                        if (err.code === 'ER_DUP_ENTRY') {
                            return res.status(409).json({ erro: 'email já cadastrado' });
                        }
                        return res.status(500).json({ erro: 'erro ao cadastrar no banco' });
                    }
                    res.status(201).json({ id: result.insertId, nome, email, mensagem: "usuário cadastrado com sucesso!" });
                }
            );
        }

    } catch (erro) {
        console.error("erro interno no servidor:", erro);
        return res.status(500).json({ erro: 'erro interno no servidor' });
    }
});

app.post('/login', (req, res) => {
    const { email, senha } = req.body;

    if (!email || !senha) {
        return res.status(400).json({ erro: 'preencha todos os campos' });
    }

    const query = 'SELECT id_usuario, nome, email, senha_hash, tipo_usuario FROM usuario WHERE email = ?';
    
    connection.query(query, [email], async (err, results) => {
        if (err) {
            console.error("erro do mysql no login:", err);
            return res.status(500).json({ erro: 'erro ao fazer login' });
        }
        
        if (results.length === 0) {
            return res.status(401).json({ erro: 'email ou senha inválidos' });
        }

        const usuarioEncontrado = results[0];

        try {
            const senhaCorreta = await bcrypt.compare(senha, usuarioEncontrado.senha_hash);

            if (!senhaCorreta) {
                return res.status(401).json({ erro: 'email ou senha inválidos' });
            }

            res.json({ 
                mensagem: 'login ok', 
                usuario: {
                    id: usuarioEncontrado.id_usuario,
                    nome: usuarioEncontrado.nome,
                    email: usuarioEncontrado.email,
                    tipo: usuarioEncontrado.tipo_usuario // || 'viajante'
                }
            });

        } catch (erro) {
            console.error("erro no comparar senhas:", erro);
            return res.status(500).json({ erro: 'erro interno ao validar senha' });
        }
    });
});

app.get('/home/:idUsuario', async (req, res) => {
    const { idUsuario } = req.params;
    const db = connection.promise();

    try {
        const [users] = await db.query('select nome, maior_idade from usuario where id_usuario = ?', [idUsuario]);
        if (users.length === 0) {
            return res.status(404).json({ erro: 'usuário não encontrado' });
        }
        const u = users[0];

        const [viagens] = await db.query(
            `select id_viagem, titulo_viagem, destino_cidade, destino_pais,
            tipo_viagem, data_inicio, data_fim, orcamento_total
            from viagem
            where id_viajante = ? and ativa = 1
            order by data_inicio asc
            limit 1`,
            [idUsuario]
        );

        if (viagens.length === 0) {
            return res.json({
                usuario: { nome: u.nome, maiorIdade: Boolean(u.maior_idade) },
                viagem: null,
                checklist: { total: 0, marcados: 0 },
                reembolsos: { emAnalise: 0 },
                despesas: []
            });
        }

        const v = viagens[0];

        const [despesas] = await db.query(
            `select categoria, descricao, valor_despesa, data_despesa
            from despesa_viagem
            where id_viagem = ?
            order by data_despesa desc`,
            [v.id_viagem]
        );

        const gasto = despesas.reduce((s, d) => s + Number(d.valor_despesa), 0);
        const ultimasDespesas = despesas.slice(0, 5).map((d) => ({
            categoria: d.categoria,
            descricao: d.descricao,
            valor: Number(d.valor_despesa)
        }));

        const [check] = await db.query(
            `select count(*) as total, coalesce(sum(item_checado), 0) as marcados
            from checklist_bagagem
            where id_viagem = ?`,
            [v.id_viagem]
        );
    
        const [reemb] = await db.query(
            `select count(*) as emAnalise
            from solicitacao_reembolso
            where id_viagem = ? and status in ('pendente', 'em_analise')`,
            [v.id_viagem]
        );

        res.json({
            usuario: {
                nome: u.nome,
                maiorIdade: Boolean(u.maior_idade)
            },
            viagem: {
                destino: v.destino_cidade,
                pais: v.destino_pais,
                titulo: v.titulo_viagem,
                periodo: `${formatarData(v.data_inicio)} - ${formatarData(v.data_fim)}`,
                tipo: v.tipo_viagem === 'negocios' ? 'Negócios' : 'Lazer',
                teto: Number(v.orcamento_total),
                gasto: Number(gasto.toFixed(2))
            },
            checklist: {
                total: Number(check[0].total),
                marcados: Number(check[0].marcados)
            },
            reembolsos: {
                emAnalise: Number(reemb[0].emAnalise)
            },
            despesas: ultimasDespesas
        });

    } catch (err) {
        console.error('erro em /home:', err);
        res.status(500).json({ erro: 'erro ao carregar home' });
    }
});

function formatarData(d) {
    if (typeof d === 'string' && d.includes('-')) {
        const [, mes, dia] = d.split('T')[0].split('-');
        return `${dia}/${mes}`;
    }
    const dt = new Date(d);
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

app.get('/alunos', (req, res) => {
    connection.query('SELECT * FROM alunos', (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao buscar alunos' });
        }
        res.json(results);
    });
});

app.get('/bagagem', (req, res) => {
    const { clima, perfil, duracao } = req.query;
    const dias = parseInt(duracao) || 1;

    const query = 'SELECT nome_item, quantidade_por_dia FROM itens_bagagem WHERE clima = ? OR perfil = ?';

    connection.query(query, [clima, perfil], (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao gerar lista de bagagem' });
        }

        const listaFinal = results.map(item => ({
            item: item.nome_item,
            quantidade: item.quantidade_por_dia * dias
        }));

        res.json(listaFinal);
    });
});

app.get('/estabelecimentos', (req, res) => {
    const { faixa_preco, categoria } = req.query;

    let query = 'SELECT * FROM estabelecimento WHERE ativo = true';
    const params = [];

    if (faixa_preco) {
        query += ' AND faixa_preco = ?';
        params.push(faixa_preco);
    }

    if (categoria) {
        query += ' AND categoria = ?';
        params.push(categoria);
    }

    query += ' ORDER BY avaliacao_media DESC';

    connection.query(query, params, (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao buscar estabelecimentos' });
        }
        res.json(results);
    });
});

function verificarAdmin(req, res, next) {
    const idAdmin = req.headers['x-admin-id'];
    if (!idAdmin) {
        return res.status(401).json({ erro: 'Acesso não autenticado.' });
    }

    connection.query(
        'SELECT tipo_usuario FROM usuario WHERE id_usuario = ?',
        [idAdmin],
        (err, results) => {
            if (err || results.length === 0 || results[0].tipo_usuario !== 'admin') {
                return res.status(403).json({ erro: 'Acesso negado. Restrito a administradores.' });
            }
            next();
        }
    );
}

app.get('/admin/dashboard', verificarAdmin, async (req, res) => {
    const db = connection.promise();
    try {
        // 1. Busca estabelecimentos
        const [estabelecimentos] = await db.query(
            'SELECT id_estabelecimento, nome, categoria, faixa_preco, avaliacao_media, horario_abertura, horario_fechamento, ativo FROM estabelecimento ORDER BY id_estabelecimento DESC'
        );

        // 2. Busca métricas de usuários
        const [usuarios] = await db.query(
            'SELECT COUNT(*) AS total, SUM(CASE WHEN maior_idade = 0 THEN 1 ELSE 0 END) AS menores FROM usuario WHERE tipo_usuario = "viajante"'
        );

        // 3. Busca reembolsos com fallback seguro caso a tabela/colunas ainda não estejam populadas
        let reembolsos = [];
        try {
            const [rowsReembolsos] = await db.query(`
                SELECT r.id_reembolso,
                       COALESCE(r.motivo, r.descricao, 'Solicitação de reembolso') AS motivo,
                       COALESCE(r.valor_solicitado, r.valor, 0) AS valor_solicitado,
                       r.status,
                       u.nome AS nome_viajante,
                       v.destino_cidade
                FROM solicitacao_reembolso r
                JOIN viagem v ON r.id_viagem = v.id_viagem
                JOIN usuario u ON v.id_viajante = u.id_usuario
                ORDER BY r.id_reembolso DESC
            `);
            reembolsos = rowsReembolsos;
        } catch (errReemb) {
            console.warn('Aviso ao consultar solicitacao_reembolso:', errReemb.message);
            // Tenta consulta simples sem JOIN caso a estrutura da tabela seja diferente
            try {
                const [simples] = await db.query('SELECT * FROM solicitacao_reembolso');
                reembolsos = simples.map(r => ({
                    id_reembolso: r.id_reembolso || r.id,
                    motivo: r.motivo || r.descricao || 'Incidente registrado',
                    valor_solicitado: Number(r.valor_solicitado || r.valor || 0),
                    status: r.status || 'pendente',
                    nome_viajante: 'Viajante',
                    destino_cidade: 'Viagem'
                }));
            } catch (e) {
                reembolsos = [];
            }
        }

        res.json({
            metricas: {
                totalViajantes: Number(usuarios[0].total || 0),
                viajantesMenores: Number(usuarios[0].menores || 0),
                estabelecimentosAtivos: estabelecimentos.filter(e => e.ativo).length,
                reembolsosPendentes: reembolsos.filter(r => r.status === 'pendente' || r.status === 'em_analise').length
            },
            estabelecimentos,
            reembolsos
        });
    } catch (err) {
        console.error('Erro detalhado no dashboard admin:', err);
        res.status(500).json({ erro: 'Erro ao carregar painel administrativo: ' + err.message });
    }
});

app.post('/admin/estabelecimentos', verificarAdmin, (req, res) => {
    const { nome, categoria, faixa_preco, latitude, longitude, horario_abertura, horario_fechamento } = req.body;

    if (!nome || !categoria || !faixa_preco) {
        return res.status(400).json({ erro: 'Nome, categoria e faixa de preço são obrigatórios.' });
    }

    const lat = latitude || -25.4284;
    const lng = longitude || -49.2733;

    const sql = `
        INSERT INTO estabelecimento (nome, categoria, faixa_preco, avaliacao_media, latitude, longitude, horario_abertura, horario_fechamento, ativo)
        VALUES (?, ?, ?, 5.00, ?, ?, ?, ?, true)
    `;

    connection.query(sql, [nome, categoria, faixa_preco, lat, lng, horario_abertura || '08:00', horario_fechamento || '22:00'], (err, result) => {
        if (err) {
            console.error('Erro ao criar estabelecimento:', err);
            return res.status(500).json({ erro: 'Erro ao salvar estabelecimento.' });
        }
        res.status(201).json({ id: result.insertId, mensagem: 'Estabelecimento cadastrado com sucesso!' });
    });
});

app.patch('/admin/estabelecimentos/:id/status', verificarAdmin, (req, res) => {
    const { id } = req.params;
    const { ativo } = req.body;

    connection.query('UPDATE estabelecimento SET ativo = ? WHERE id_estabelecimento = ?', [ativo ? 1 : 0, id], (err) => {
        if (err) {
            return res.status(500).json({ erro: 'Erro ao atualizar status do estabelecimento.' });
        }
        res.json({ mensagem: 'Status atualizado com sucesso!' });
    });
});

app.patch('/admin/reembolsos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;
    const { status } = req.body; // 'aprovado', 'rejeitado' ou 'em_analise'

    if (!['aprovado', 'rejeitado', 'em_analise'].includes(status)) {
        return res.status(400).json({ erro: 'Status inválido.' });
    }

    connection.query('UPDATE solicitacao_reembolso SET status = ? WHERE id_reembolso = ?', [status, id], (err) => {
        if (err) {
            return res.status(500).json({ erro: 'Erro ao atualizar solicitação de reembolso.' });
        }
        res.json({ mensagem: `Solicitação marcada como ${status}.` });
    });
});

// Editar dados do estabelecimento (Nome, Categoria, Faixa de Preço e Horários)
app.put('/admin/estabelecimentos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;
    const { nome, categoria, faixa_preco, horario_abertura, horario_fechamento } = req.body;

    if (!nome || !categoria || !faixa_preco) {
        return res.status(400).json({ erro: 'Nome, categoria e faixa de preço são obrigatórios.' });
    }

    const sql = `
        UPDATE estabelecimento 
        SET nome = ?, categoria = ?, faixa_preco = ?, horario_abertura = ?, horario_fechamento = ?
        WHERE id_estabelecimento = ?
    `;

    connection.query(
        sql,
        [nome, categoria, faixa_preco, horario_abertura || '08:00', horario_fechamento || '22:00', id],
        (err) => {
            if (err) {
                console.error('Erro ao editar estabelecimento:', err);
                return res.status(500).json({ erro: 'Erro ao atualizar estabelecimento.' });
            }
            res.json({ mensagem: 'Estabelecimento atualizado com sucesso!' });
        }
    );
});

app.delete('/admin/estabelecimentos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;

    connection.query('DELETE FROM estabelecimento WHERE id_estabelecimento = ?', [id], (err) => {
        if (err) {
            console.error('Erro ao excluir estabelecimento:', err);
            return res.status(500).json({ erro: 'Erro ao remover estabelecimento. Verifique se há avaliações vinculadas.' });
        }
        res.json({ mensagem: 'Estabelecimento removido com sucesso!' });
    });
});

app.get('/checklist/:idUsuario', (req, res) => {
    const { idUsuario } = req.params;
    connection.query(
        'SELECT * FROM checklist_item WHERE id_usuario = ? ORDER BY concluido ASC, id_item DESC',
        [idUsuario],
        (err, rows) => {
            if (err) {
                console.error('Erro ao buscar checklist:', err);
                return res.status(500).json({ erro: 'Erro ao carregar checklist.' });
            }
            res.json(rows);
        }
    );
});

app.post('/checklist/gerar', (req, res) => {
    const { idUsuario, dias, clima, perfil, limparAnteriores } = req.body;
    const qtdDias = Math.max(1, parseInt(dias, 10) || 3);

    if (!idUsuario) {
        return res.status(400).json({ erro: 'Usuário não identificado.' });
    }

    const itensBase = [
        { nome: 'Documento com foto (RG/CNH/Passaporte)', qtd: 1, cat: 'documentos' },
        { nome: 'Carregador de celular e powerbank', qtd: 1, cat: 'eletronicos' },
        { nome: 'Kit higiene pessoal (escova, pasta, desodorante)', qtd: 1, cat: 'higiene' },
        { nome: 'Trocas de roupa íntima e meias', qtd: qtdDias + 1, cat: 'vestuario' },
        { nome: 'Camisetas / blusas básicas', qtd: qtdDias, cat: 'vestuario' },
        { nome: 'Calças / bermudas', qtd: Math.ceil(qtdDias / 2), cat: 'vestuario' }
    ];

    if (clima === 'frio') {
        itensBase.push(
            { nome: 'Casaco pesado / jaqueta térmica', qtd: Math.max(1, Math.ceil(qtdDias / 3)), cat: 'clima' },
            { nome: 'Blusa de segunda pele / tricô', qtd: Math.ceil(qtdDias / 2), cat: 'clima' }
        );
    } else if (clima === 'calor') {
        itensBase.push(
            { nome: 'Protetor solar e óculos de sol', qtd: 1, cat: 'clima' },
            { nome: 'Roupa de banho / chinelo', qtd: 1, cat: 'clima' }
        );
    } else {
        itensBase.push(
            { nome: 'Corta-vento ou moletom leve', qtd: 1, cat: 'clima' },
            { nome: 'Guarda-chuva compacto', qtd: 1, cat: 'clima' }
        );
    }

    if (perfil === 'trabalho') {
        itensBase.push(
            { nome: 'Notebook e carregador', qtd: 1, cat: 'perfil' },
            { nome: 'Roupa social / alinhada', qtd: Math.ceil(qtdDias / 2), cat: 'perfil' }
        );
    } else if (perfil === 'aventura') {
        itensBase.push(
            { nome: 'Tênis confortável para trilha/caminhada', qtd: 1, cat: 'perfil' },
            { nome: 'Garrafa térmica e repelente', qtd: 1, cat: 'perfil' }
        );
    } else {
        itensBase.push(
            { nome: 'Tênis confortável para passeios', qtd: 1, cat: 'perfil' },
            { nome: 'Mochila pequena para o dia a dia', qtd: 1, cat: 'perfil' }
        );
    }

    const inserirItens = () => {
        const values = itensBase.map(item => [idUsuario, item.nome, item.qtd, item.cat, 0]);
        connection.query(
            'INSERT INTO checklist_item (id_usuario, nome_item, quantidade, categoria, concluido) VALUES ?',
            [values],
            (err) => {
                if (err) {
                    console.error('Erro checklist:', err);
                    return res.status(500).json({ erro: 'Erro no banco: ' + err.message });
                }
                res.status(201).json({ mensagem: 'Lista de bagagem gerada com sucesso!' });
            }
        );
    };

    if (limparAnteriores) {
        connection.query('DELETE FROM checklist_item WHERE id_usuario = ?', [idUsuario], () => inserirItens());
    } else {
        inserirItens();
    }
});

app.post('/checklist', (req, res) => {
    const { idUsuario, nome_item, quantidade } = req.body;
    if (!idUsuario || !nome_item) {
        return res.status(400).json({ erro: 'Informe o nome do item.' });
    }
    connection.query(
        'INSERT INTO checklist_item (id_usuario, nome_item, quantidade, categoria, concluido) VALUES (?, ?, ?, "manual", 0)',
        [idUsuario, nome_item, Math.max(1, parseInt(quantidade, 10) || 1)],
        (err) => {
            if (err) {
                console.error('Erro checklist:', err);
                return res.status(500).json({ erro: 'Erro no banco: ' + err.message });
            }
            res.status(201).json({ mensagem: 'Item adicionado!' });
        }
    );
});

app.patch('/checklist/:idItem', (req, res) => {
    const { idItem } = req.params;
    const { concluido } = req.body;
    connection.query(
        'UPDATE checklist_item SET concluido = ? WHERE id_item = ?',
        [concluido ? 1 : 0, idItem],
        (err) => {
            if (err) return res.status(500).json({ erro: 'Erro ao atualizar item.' });
            res.json({ mensagem: 'Atualizado!' });
        }
    );
});

app.delete('/checklist/:idItem', (req, res) => {
    const { idItem } = req.params;
    connection.query('DELETE FROM checklist_item WHERE id_item = ?', [idItem], (err) => {
        if (err) return res.status(500).json({ erro: 'Erro ao remover item.' });
        res.json({ mensagem: 'Removido!' });
    });
});

app.listen(port, '0.0.0.0', () => {
    console.log(`servidor rodando em http://localhost:${port}/ e http://127.0.0.1:${port}/`);
});