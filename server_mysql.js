const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bcrypt = require('bcryptjs');

const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());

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
                INSERT INTO usuario (nome, email, senha_hash, data_nascimento, eh_maior_idade, tipo_perfil, consentimento_lgpd_geo)
                VALUES (?, ?, ?, ?, 1, 'administrador', 0)
            `;
            connection.query(sqlAdmin, ['Administrador LaviAir', emailAdmin, hashAdmin, '1995-01-01'], (errInsert) => {
                if (errInsert) {
                    console.error('Erro ao inserir admin:', errInsert);
                    return;
                }
            });
        }
    });

    connection.query(`
        CREATE TABLE IF NOT EXISTS checklist_bagagem (
            id_checklist_item INT AUTO_INCREMENT PRIMARY KEY,
            id_viagem INT NOT NULL,
            nome_item VARCHAR(120) NOT NULL,
            item_checado TINYINT(1) NOT NULL DEFAULT 0,
            incluso_manualmente TINYINT(1) NOT NULL DEFAULT 0,
            FOREIGN KEY (id_viagem) REFERENCES viagem(id_viagem) ON DELETE CASCADE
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
            const query = 'insert into usuario (nome, email, senha_hash, data_nascimento, eh_maior_idade, id_responsavel_legal, consentimento_lgpd_geo) values (?, ?, ?, ?, ?, ?, ?)';
            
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

    const query = 'SELECT id_usuario, nome, email, senha_hash, tipo_perfil FROM usuario WHERE email = ?';
    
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
                    tipo: usuarioEncontrado.tipo_perfil 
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
        const [users] = await db.query('select nome, eh_maior_idade from usuario where id_usuario = ?', [idUsuario]);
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
                usuario: { nome: u.nome, maiorIdade: Boolean(u.eh_maior_idade) },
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
                maiorIdade: Boolean(u.eh_maior_idade)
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
        'SELECT tipo_perfil FROM usuario WHERE id_usuario = ?',
        [idAdmin],
        (err, results) => {
            if (err || results.length === 0 || results[0].tipo_perfil !== 'administrador') {
                return res.status(403).json({ erro: 'Acesso negado. Restrito a administradores.' });
            }
            next();
        }
    );
}

app.get('/admin/dashboard', verificarAdmin, async (req, res) => {
    const db = connection.promise();
    try {
        const [estabelecimentos] = await db.query(
            'SELECT id_estabelecimento, nome, categoria, faixa_preco, avaliacao_media, horario_abertura, horario_fechamento, ativo FROM estabelecimento ORDER BY id_estabelecimento DESC'
        );

        const [usuarios] = await db.query(
            'SELECT COUNT(*) AS total, SUM(CASE WHEN eh_maior_idade = 0 THEN 1 ELSE 0 END) AS menores FROM usuario WHERE tipo_perfil = "viajante_solo" OR tipo_perfil = "viajante_dependente"'
        );

        let reembolsos = [];
        try {
            const [rowsReembolsos] = await db.query(`
                SELECT r.id_reembolso,
                       r.descricao_incidente AS motivo,
                       r.valor_total_pleiteado AS valor_solicitado,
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
            try {
                const [simples] = await db.query('SELECT * FROM solicitacao_reembolso');
                reembolsos = simples.map(r => ({
                    id_reembolso: r.id_reembolso || r.id,
                    motivo: r.descricao_incidente || 'Incidente registrado',
                    valor_solicitado: Number(r.valor_total_pleiteado || 0),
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

// ROTAS DE ADMINISTRAÇÃO (CRUD de Estabelecimentos e Reembolsos)
app.post('/admin/estabelecimentos', verificarAdmin, (req, res) => {
    const { nome, categoria, faixa_preco, latitude, longitude, horario_abertura, horario_fechamento } = req.body;
    if (!nome || !categoria || !faixa_preco) {
        return res.status(400).json({ erro: 'Nome, categoria e faixa de preço são obrigatórios.' });
    }
    const lat = latitude || -25.4284;
    const lng = longitude || -49.2733;
    const sql = `INSERT INTO estabelecimento (nome, categoria, faixa_preco, avaliacao_media, latitude, longitude, horario_abertura, horario_fechamento, ativo) VALUES (?, ?, ?, 5.00, ?, ?, ?, ?, true)`;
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
        if (err) return res.status(500).json({ erro: 'Erro ao atualizar status do estabelecimento.' });
        res.json({ mensagem: 'Status atualizado com sucesso!' });
    });
});

app.patch('/admin/reembolsos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    if (!['aprovado', 'rejeitado', 'em_analise'].includes(status)) {
        return res.status(400).json({ erro: 'Status inválido.' });
    }
    connection.query('UPDATE solicitacao_reembolso SET status = ? WHERE id_reembolso = ?', [status, id], (err) => {
        if (err) return res.status(500).json({ erro: 'Erro ao atualizar solicitação de reembolso.' });
        res.json({ mensagem: `Solicitação marcada como ${status}.` });
    });
});

app.put('/admin/estabelecimentos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;
    const { nome, categoria, faixa_preco, horario_abertura, horario_fechamento } = req.body;
    if (!nome || !categoria || !faixa_preco) {
        return res.status(400).json({ erro: 'Nome, categoria e faixa de preço são obrigatórios.' });
    }
    const sql = `UPDATE estabelecimento SET nome = ?, categoria = ?, faixa_preco = ?, horario_abertura = ?, horario_fechamento = ? WHERE id_estabelecimento = ?`;
    connection.query(sql, [nome, categoria, faixa_preco, horario_abertura || '08:00', horario_fechamento || '22:00', id], (err) => {
        if (err) return res.status(500).json({ erro: 'Erro ao atualizar estabelecimento.' });
        res.json({ mensagem: 'Estabelecimento atualizado com sucesso!' });
    });
});

app.delete('/admin/estabelecimentos/:id', verificarAdmin, (req, res) => {
    const { id } = req.params;
    connection.query('DELETE FROM estabelecimento WHERE id_estabelecimento = ?', [id], (err) => {
        if (err) return res.status(500).json({ erro: 'Erro ao remover estabelecimento.' });
        res.json({ mensagem: 'Estabelecimento removido com sucesso!' });
    });
});

app.get('/checklist/:idUsuario', async (req, res) => {
    const { idUsuario } = req.params;
    const db = connection.promise();

    try {
        // 1. Busca a viagem ativa do usuário
        const [viagens] = await db.query('SELECT id_viagem FROM viagem WHERE id_viajante = ? AND ativa = 1 LIMIT 1', [idUsuario]);
        
        // Se não tiver viagem ativa, o checklist é vazio
        if (viagens.length === 0) {
            return res.json([]); 
        }

        // 2. Busca o checklist dessa viagem
        const [rows] = await db.query(
            'SELECT * FROM checklist_bagagem WHERE id_viagem = ? ORDER BY item_checado ASC, id_checklist_item DESC', 
            [viagens[0].id_viagem]
        );
        
        res.json(rows);
    } catch (err) {
        console.error('Erro ao buscar checklist:', err);
        res.status(500).json({ erro: 'Erro ao carregar checklist.' });
    }
});

app.post('/checklist/gerar', async (req, res) => {
    const { idUsuario, dias, clima, perfil, limparAnteriores } = req.body;
    const qtdDias = Math.max(1, parseInt(dias, 10) || 3);
    if (!idUsuario) return res.status(400).json({ erro: 'Usuário não identificado.' });

    const db = connection.promise();
    try {
        const [viagens] = await db.query('SELECT id_viagem FROM viagem WHERE id_viajante = ? AND ativa = 1 LIMIT 1', [idUsuario]);
        if (viagens.length === 0) {
            return res.status(400).json({ erro: 'Você precisa de uma viagem ativa para gerar o checklist.' });
        }
        const idViagem = viagens[0].id_viagem;

        const itensBase = [
            { nome: 'Documento com foto', cat: 'documentos' },
            { nome: 'Carregador e powerbank', cat: 'eletronicos' },
            { nome: 'Kit higiene', cat: 'higiene' },
            { nome: 'Roupas íntimas', cat: 'vestuario' }
        ];

        const inserirItens = async () => {
            if (limparAnteriores) {
                await db.query('DELETE FROM checklist_bagagem WHERE id_viagem = ?', [idViagem]);
            }
            // O DER exige id_viagem, nome_item e item_checado
            const values = itensBase.map(item => [idViagem, item.nome, 0]); 
            await db.query('INSERT INTO checklist_bagagem (id_viagem, nome_item, item_checado) VALUES ?', [values]);
            res.status(201).json({ mensagem: 'Lista gerada!' });
        };

        await inserirItens();

    } catch (err) {
        console.error('Erro ao gerar checklist:', err);
        res.status(500).json({ erro: 'Erro no banco: ' + err.message });
    }
});

app.post('/checklist', async (req, res) => {
    const { idUsuario, nome_item } = req.body;
    if (!idUsuario || !nome_item) return res.status(400).json({ erro: 'Informe o nome do item.' });

    const db = connection.promise();
    try {
        const [viagens] = await db.query('SELECT id_viagem FROM viagem WHERE id_viajante = ? AND ativa = 1 LIMIT 1', [idUsuario]);
        if (viagens.length === 0) {
            return res.status(400).json({ erro: 'Você precisa de uma viagem ativa.' });
        }

        await db.query(
            'INSERT INTO checklist_bagagem (id_viagem, nome_item, item_checado, incluso_manualmente) VALUES (?, ?, 0, 1)', 
            [viagens[0].id_viagem, nome_item]
        );
        res.status(201).json({ mensagem: 'Item adicionado!' });
    } catch (err) {
        console.error('Erro ao adicionar item:', err);
        res.status(500).json({ erro: 'Erro no banco.' });
    }
});

app.patch('/checklist/:idItem', (req, res) => {
    const { idItem } = req.params;
    const { item_checado } = req.body;
    
    connection.query(
        'UPDATE checklist_bagagem SET item_checado = ? WHERE id_checklist_item = ?', 
        [item_checado ? 1 : 0, idItem], 
        (err) => {
            if (err) return res.status(500).json({ erro: 'Erro ao atualizar item.' });
            res.json({ mensagem: 'Atualizado!' });
        }
    );
});

app.delete('/checklist/:idItem', (req, res) => {
    const { idItem } = req.params;
    connection.query('DELETE FROM checklist_bagagem WHERE id_checklist_item = ?', [idItem], (err) => {
        if (err) return res.status(500).json({ erro: 'Erro ao remover item.' });
        res.json({ mensagem: 'Removido!' });
    });
});

app.listen(port, '0.0.0.0', () => {
    console.log(`Servidor rodando em http://localhost:${port}/`);
});