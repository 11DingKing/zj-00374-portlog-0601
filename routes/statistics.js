const express = require('express');
const router = express.Router();
const ImportRecord = require('../models/ImportRecord');
const Port = require('../models/Port');
const FruitCategory = require('../models/FruitCategory');
const sequelize = require('../config/database');
const { Op, col, fn } = require('sequelize');

function getYearFromYM(ym) {
  return parseInt(ym.substring(0, 4));
}

function subtractYear(ym, years = 1) {
  const year = parseInt(ym.substring(0, 4)) - years;
  const month = ym.substring(5, 7);
  return `${year}-${month}`;
}

router.get('/overview', async (req, res) => {
  try {
    const { yearMonth, startMonth, endMonth } = req.query;
    
    const where = {};
    if (yearMonth) {
      where.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      where.yearMonth = ymWhere;
    }

    const [portCount, categoryStats, importStats] = await Promise.all([
      Port.count(),
      FruitCategory.findAll({
        attributes: ['status', [fn('COUNT', col('id')), 'count']],
        group: ['status']
      }),
      ImportRecord.findAll({
        where,
        attributes: [
          [fn('SUM', col('quantity')), 'totalQuantity'],
          [fn('SUM', col('value')), 'totalValue'],
          [fn('SUM', col('batch_count')), 'totalBatches'],
          [fn('COUNT', fn('DISTINCT', col('port_id'))), 'activePorts'],
          [fn('COUNT', fn('DISTINCT', col('category_id'))), 'activeCategories']
        ],
        include: [{
          model: FruitCategory,
          as: 'category',
          attributes: [],
          where: { status: '已准入' },
          required: true
        }],
        raw: true
      })
    ]);

    const statusBreakdown = {};
    for (const s of categoryStats) {
      statusBreakdown[s.status] = parseInt(s.dataValues.count);
    }

    const stats = importStats[0] || {};

    res.json({
      code: 0,
      message: 'success',
      data: {
        period: { yearMonth, startMonth, endMonth },
        ports: {
          total: portCount,
          activeInPeriod: parseInt(stats.activePorts) || 0
        },
        categories: {
          total: Object.values(statusBreakdown).reduce((a, b) => a + b, 0),
          byStatus: statusBreakdown,
          activeInPeriod: parseInt(stats.activeCategories) || 0
        },
        imports: {
          totalQuantity: parseFloat(stats.totalQuantity) || 0,
          totalValue: parseFloat(stats.totalValue) || 0,
          totalBatches: parseInt(stats.totalBatches) || 0
        }
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/by-port', async (req, res) => {
  try {
    const { portId, yearMonth, startMonth, endMonth, sourceCountry } = req.query;
    
    const recordWhere = {};
    if (portId) recordWhere.portId = portId;
    
    if (yearMonth) {
      recordWhere.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      recordWhere.yearMonth = ymWhere;
    }

    const categoryInclude = {
      model: FruitCategory,
      as: 'category',
      attributes: ['id', 'name', 'sourceCountry', 'status'],
      where: { status: '已准入' },
      required: true
    };
    if (sourceCountry) {
      categoryInclude.where.sourceCountry = sourceCountry;
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        'portId',
        [fn('SUM', col('quantity')), 'totalQuantity'],
        [fn('SUM', col('value')), 'totalValue'],
        [fn('SUM', col('batch_count')), 'totalBatches'],
        [fn('COUNT', fn('DISTINCT', col('category_id'))), 'categoryCount']
      ],
      include: [
        categoryInclude,
        { model: Port, as: 'port', attributes: ['id', 'name', 'type', 'location'] }
      ],
      group: ['port_id'],
      order: [[fn('SUM', col('value')), 'DESC']],
      raw: true,
      nest: true
    });

    const result = records.map(r => ({
      port: r.port,
      categoryCount: parseInt(r.categoryCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0
    }));

    res.json({
      code: 0,
      message: 'success',
      data: {
        period: { yearMonth, startMonth, endMonth, sourceCountry },
        list: result,
        total: result.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/by-category', async (req, res) => {
  try {
    const { categoryId, yearMonth, startMonth, endMonth, portId, sourceCountry, name } = req.query;
    
    const recordWhere = {};
    if (portId) recordWhere.portId = portId;
    
    if (yearMonth) {
      recordWhere.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      recordWhere.yearMonth = ymWhere;
    }

    const categoryWhere = { status: '已准入' };
    if (categoryId) categoryWhere.id = categoryId;
    if (sourceCountry) categoryWhere.sourceCountry = sourceCountry;
    if (name) categoryWhere.name = { [Op.like]: `%${name}%` };

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        'categoryId',
        [fn('SUM', col('quantity')), 'totalQuantity'],
        [fn('SUM', col('value')), 'totalValue'],
        [fn('SUM', col('batch_count')), 'totalBatches'],
        [fn('COUNT', fn('DISTINCT', col('port_id'))), 'portCount']
      ],
      include: [{
        model: FruitCategory,
        as: 'category',
        attributes: ['id', 'name', 'sourceCountry', 'firstApprovalDate'],
        where: categoryWhere,
        required: true
      }],
      group: ['category_id'],
      order: [[fn('SUM', col('value')), 'DESC']],
      raw: true,
      nest: true
    });

    const result = records.map(r => ({
      category: r.category,
      portCount: parseInt(r.portCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0
    }));

    res.json({
      code: 0,
      message: 'success',
      data: {
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/by-country', async (req, res) => {
  try {
    const { yearMonth, startMonth, endMonth, portId } = req.query;
    
    const recordWhere = {};
    if (portId) recordWhere.portId = portId;
    
    if (yearMonth) {
      recordWhere.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      recordWhere.yearMonth = ymWhere;
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        [fn('SUM', col('quantity')), 'totalQuantity'],
        [fn('SUM', col('value')), 'totalValue'],
        [fn('SUM', col('batch_count')), 'totalBatches'],
        [fn('COUNT', fn('DISTINCT', col('category_id'))), 'categoryCount'],
        [fn('COUNT', fn('DISTINCT', col('port_id'))), 'portCount']
      ],
      include: [{
        model: FruitCategory,
        as: 'category',
        attributes: ['sourceCountry'],
        where: { status: '已准入' },
        required: true
      }],
      group: ['category.source_country'],
      order: [[fn('SUM', col('value')), 'DESC']],
      raw: true,
      nest: true
    });

    const result = records.map(r => ({
      sourceCountry: r.category.sourceCountry,
      categoryCount: parseInt(r.categoryCount) || 0,
      portCount: parseInt(r.portCount) || 0,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0
    }));

    res.json({
      code: 0,
      message: 'success',
      data: {
        period: { yearMonth, startMonth, endMonth, portId },
        list: result,
        total: result.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/port/:id/approved-categories', async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }

    const allCategories = await FruitCategory.findAll();
    const approved = allCategories.filter(cat => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === '已准入';
    });

    const pending = allCategories.filter(cat => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === '拟备案';
    });

    const suspended = allCategories.filter(cat => {
      const ids = cat.applicablePortIds || [];
      return ids.includes(portId) && cat.status === '暂停';
    });

    const countries = new Set(approved.map(c => c.sourceCountry));

    res.json({
      code: 0,
      message: 'success',
      data: {
        port: port.toJSON(),
        summary: {
          totalApplicable: approved.length + pending.length + suspended.length,
          approvedCount: approved.length,
          pendingCount: pending.length,
          suspendedCount: suspended.length,
          sourceCountryCount: countries.size
        },
        approved: approved.map(c => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry,
          firstApprovalDate: c.firstApprovalDate
        })),
        pending: pending.map(c => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry
        })),
        suspended: suspended.map(c => ({
          id: c.id,
          name: c.name,
          sourceCountry: c.sourceCountry,
          suspensionDate: c.suspensionDate,
          suspensionReason: c.suspensionReason
        }))
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/category/:id/yoy', async (req, res) => {
  try {
    const categoryId = parseInt(req.params.id);
    const { yearMonth, portId } = req.query;

    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ code: 1, message: '请提供有效的yearMonth参数（YYYY-MM格式）' });
    }

    const category = await FruitCategory.findByPk(categoryId);
    if (!category) {
      return res.status(404).json({ code: 1, message: '品类不存在' });
    }

    const currentYM = yearMonth;
    const currentYear = getYearFromYM(currentYM);
    const lastYearYM = subtractYear(currentYM, 1);
    const currentStart = `${currentYear}-01`;
    const lastYear = currentYear - 1;
    const lastYearStart = `${lastYear}-01`;
    const lastYearEnd = `${lastYear}-12`;

    const currentMonthEnd = currentYM;
    const lastYearMonthEnd = lastYearYM;

    const buildWhere = (start, end) => {
      const w = {
        categoryId,
        yearMonth: { [Op.between]: [start, end] }
      };
      if (portId) w.portId = portId;
      return w;
    };

    const fetchSum = async (where) => {
      const result = await ImportRecord.findAll({
        where,
        attributes: [
          [fn('SUM', col('quantity')), 'qty'],
          [fn('SUM', col('value')), 'val']
        ],
        include: [{
          model: FruitCategory,
          as: 'category',
          attributes: [],
          where: { status: '已准入' },
          required: true
        }],
        raw: true
      });
      return {
        quantity: parseFloat(result[0]?.qty) || 0,
        value: parseFloat(result[0]?.val) || 0
      };
    };

    const fetchMonthly = async (start, end) => {
      const w = {
        categoryId,
        yearMonth: { [Op.between]: [start, end] }
      };
      if (portId) w.portId = portId;

      const records = await ImportRecord.findAll({
        where: w,
        attributes: [
          'yearMonth',
          [fn('SUM', col('quantity')), 'qty'],
          [fn('SUM', col('value')), 'val']
        ],
        include: [{
          model: FruitCategory,
          as: 'category',
          attributes: [],
          where: { status: '已准入' },
          required: true
        }],
        group: ['yearMonth'],
        order: [['yearMonth', 'ASC']],
        raw: true
      });
      return records.map(r => ({
        yearMonth: r.yearMonth,
        quantity: parseFloat(r.qty) || 0,
        value: parseFloat(r.val) || 0
      }));
    };

    const [
      currentMonth, lastYearMonth,
      currentYTD, lastYearYTD,
      currentMonthly, lastYearMonthly
    ] = await Promise.all([
      fetchSum({ categoryId, yearMonth: currentYM, ...(portId ? { portId } : {}) }),
      fetchSum({ categoryId, yearMonth: lastYearYM, ...(portId ? { portId } : {}) }),
      fetchSum(buildWhere(currentStart, currentMonthEnd)),
      fetchSum(buildWhere(lastYearStart, lastYearMonthEnd)),
      fetchMonthly(currentStart, currentMonthEnd),
      fetchMonthly(lastYearStart, lastYearMonthEnd)
    ]);

    const calcYoY = (curr, last) => {
      if (last === 0) return curr > 0 ? null : 0;
      return parseFloat(((curr - last) / last * 100).toFixed(2));
    };

    res.json({
      code: 0,
      message: 'success',
      data: {
        category: {
          id: category.id,
          name: category.name,
          sourceCountry: category.sourceCountry,
          status: category.status
        },
        scope: portId ? { portId } : { allPorts: true },
        monthComparison: {
          currentMonth: currentYM,
          lastYearMonth: lastYearYM,
          current: currentMonth,
          lastYear: lastYearMonth,
          quantityYoY: calcYoY(currentMonth.quantity, lastYearMonth.quantity),
          valueYoY: calcYoY(currentMonth.value, lastYearMonth.value)
        },
        ytdComparison: {
          currentPeriod: `${currentStart} ~ ${currentMonthEnd}`,
          lastYearPeriod: `${lastYearStart} ~ ${lastYearMonthEnd}`,
          current: currentYTD,
          lastYear: lastYearYTD,
          quantityYoY: calcYoY(currentYTD.quantity, lastYearYTD.quantity),
          valueYoY: calcYoY(currentYTD.value, lastYearYTD.value)
        },
        monthlyTrend: {
          currentYear: currentMonthly,
          lastYear: lastYearMonthly
        }
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/time-series', async (req, res) => {
  try {
    const { 
      dimension = 'month', 
      startMonth, endMonth,
      portId, categoryId, sourceCountry
    } = req.query;

    if (!startMonth || !endMonth) {
      return res.status(400).json({ code: 1, message: '请提供startMonth和endMonth参数' });
    }

    const recordWhere = {
      yearMonth: { [Op.between]: [startMonth, endMonth] }
    };
    if (portId) recordWhere.portId = portId;
    if (categoryId) recordWhere.categoryId = categoryId;

    const categoryInclude = {
      model: FruitCategory,
      as: 'category',
      attributes: ['sourceCountry'],
      where: { status: '已准入' },
      required: true
    };
    if (sourceCountry) {
      categoryInclude.where.sourceCountry = sourceCountry;
    }

    let groupField;
    if (dimension === 'month') {
      groupField = 'yearMonth';
    } else if (dimension === 'quarter') {
      groupField = [fn('SUBSTR', col('yearMonth'), 1, 4), fn('((CAST(SUBSTR(col(\'yearMonth\'), 6, 2) AS INTEGER) - 1) / 3 + 1)')];
    } else if (dimension === 'year') {
      groupField = fn('SUBSTR', col('yearMonth'), 1, 4);
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        dimension === 'month' ? 'yearMonth' : [fn('SUBSTR', col('yearMonth'), 1, 4), 'year'],
        dimension === 'quarter' ? [fn('((CAST(SUBSTR(col(\'yearMonth\'), 6, 2) AS INTEGER) - 1) / 3 + 1)'), 'quarter'] : '1',
        [fn('SUM', col('quantity')), 'totalQuantity'],
        [fn('SUM', col('value')), 'totalValue'],
        [fn('SUM', col('batch_count')), 'totalBatches']
      ],
      include: [categoryInclude],
      group: dimension === 'month' ? ['yearMonth'] : [fn('SUBSTR', col('yearMonth'), 1, 4)],
      order: dimension === 'month' ? [['yearMonth', 'ASC']] : [[1, 'ASC']],
      raw: true
    });

    let result;
    if (dimension === 'month') {
      result = records.map(r => ({
        period: r.yearMonth,
        totalQuantity: parseFloat(r.totalQuantity) || 0,
        totalValue: parseFloat(r.totalValue) || 0,
        totalBatches: parseInt(r.totalBatches) || 0
      }));
    } else {
      const aggregated = {};
      for (const r of records) {
        const year = r.yearMonth ? r.yearMonth.substring(0, 4) : (r.year || Object.values(r)[0]);
        let period;
        if (dimension === 'year') {
          period = year;
        } else {
          const month = parseInt(r.yearMonth ? r.yearMonth.substring(5, 7) : '1');
          const quarter = Math.ceil(month / 3);
          period = `${year}Q${quarter}`;
        }
        if (!aggregated[period]) {
          aggregated[period] = { period, totalQuantity: 0, totalValue: 0, totalBatches: 0 };
        }
        aggregated[period].totalQuantity += parseFloat(r.totalQuantity) || 0;
        aggregated[period].totalValue += parseFloat(r.totalValue) || 0;
        aggregated[period].totalBatches += parseInt(r.totalBatches) || 0;
      }
      result = Object.values(aggregated).sort((a, b) => a.period.localeCompare(b.period));
    }

    res.json({
      code: 0,
      message: 'success',
      data: {
        dimension,
        filters: { portId, categoryId, sourceCountry },
        period: { startMonth, endMonth },
        list: result,
        total: result.length
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

router.get('/port/:id/ranking', async (req, res) => {
  try {
    const portId = parseInt(req.params.id);
    const { yearMonth, startMonth, endMonth, topN = 10, sortBy = 'value' } = req.query;

    const port = await Port.findByPk(portId);
    if (!port) {
      return res.status(404).json({ code: 1, message: '口岸不存在' });
    }

    const recordWhere = { portId };
    if (yearMonth) {
      recordWhere.yearMonth = yearMonth;
    } else if (startMonth || endMonth) {
      const ymWhere = {};
      if (startMonth) ymWhere[Op.gte] = startMonth;
      if (endMonth) ymWhere[Op.lte] = endMonth;
      recordWhere.yearMonth = ymWhere;
    }

    const records = await ImportRecord.findAll({
      where: recordWhere,
      attributes: [
        'categoryId',
        [fn('SUM', col('quantity')), 'totalQuantity'],
        [fn('SUM', col('value')), 'totalValue'],
        [fn('SUM', col('batch_count')), 'totalBatches']
      ],
      include: [{
        model: FruitCategory,
        as: 'category',
        attributes: ['id', 'name', 'sourceCountry'],
        where: { status: '已准入' },
        required: true
      }],
      group: ['category_id'],
      order: [[fn('SUM', col(sortBy === 'value' ? 'value' : 'quantity')), 'DESC']],
      limit: parseInt(topN),
      raw: true,
      nest: true
    });

    let rank = 1;
    const result = records.map(r => ({
      rank: rank++,
      category: r.category,
      totalQuantity: parseFloat(r.totalQuantity) || 0,
      totalValue: parseFloat(r.totalValue) || 0,
      totalBatches: parseInt(r.totalBatches) || 0
    }));

    res.json({
      code: 0,
      message: 'success',
      data: {
        port: port.toJSON(),
        period: { yearMonth, startMonth, endMonth },
        sortBy,
        topN: parseInt(topN),
        ranking: result
      }
    });
  } catch (error) {
    res.status(500).json({ code: 1, message: error.message });
  }
});

module.exports = router;
