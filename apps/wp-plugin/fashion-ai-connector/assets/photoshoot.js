/* Fashion AI — «عکاسی مجازی» meta box (wp-admin only; no storefront script). */
(function ($) {
  'use strict';
  var cfg = window.faicPhotoshoot;
  var box = $('#faic-ps');
  if (!cfg || !box.length) return;
  var productId = box.data('product');
  var shotCost = Number(box.data('shot-cost')) || 0;
  var timer = null;

  function msg(text) {
    box.find('.faic-msg').text(text || '');
  }

  function post(action, data) {
    return $.post(
      cfg.ajaxUrl,
      $.extend({ action: 'faic_ps_' + action, nonce: cfg.nonce, product: productId }, data),
    );
  }

  function errorText(xhr) {
    var d = xhr && xhr.responseJSON && xhr.responseJSON.data;
    if (d && d.code === 'WOO_IMAGE_INVALID') return cfg.i18n.notReady;
    return (d && (d.message || d.code)) || 'Error';
  }

  function updateCost() {
    var n = box.find('.faic-shots input:checked').length;
    box.find('.faic-cost').text((n * shotCost).toLocaleString('fa-IR'));
  }

  function renderBatch(batch) {
    var out = box.find('.faic-results').empty();
    if (!batch || !batch.rows || !batch.rows.length) return;
    var running = false;
    batch.rows[0].shots.forEach(function (cell) {
      if (cell.status === 'QUEUED' || cell.status === 'RUNNING') running = true;
      var row = $('<div class="faic-cell" style="margin:8px 0"/>')
        .attr('data-job', cell.jobId)
        .attr('data-shot', cell.shotType);
      row.append($('<strong/>').text(cell.shotType + ' — ' + cell.status));
      var imgs = $('<div style="display:flex;gap:8px;flex-wrap:wrap"/>');
      (cell.images || []).forEach(function (img) {
        var label = $('<label style="text-align:center"/>');
        label.append($('<img width="120" alt=""/>').attr('src', img.url));
        label.append($('<br/>'));
        var cb = $('<input type="checkbox"/>')
          .val(img.mediaId)
          .prop('checked', img.status === 'APPROVED');
        label.append(cb).append(' ').append($('<small/>').text(cfg.i18n.aiBadge));
        imgs.append(label);
      });
      row.append(imgs);
      out.append(row);
    });
    if (running) {
      msg(cfg.i18n.running);
      clearTimeout(timer);
      timer = setTimeout(refresh, 5000);
      return;
    }
    if (batch.status === 'DONE') {
      msg(cfg.i18n.published);
      return;
    }
    msg(cfg.i18n.review);
    var featured = $('<select class="faic-featured"/>');
    batch.rows[0].shots.forEach(function (c) {
      featured.append($('<option/>').val(c.shotType).text(c.shotType));
    });
    out.append(
      $('<p/>')
        .append(featured)
        .append(' ')
        .append($('<button type="button" class="button button-primary faic-publish"/>').text('✓')),
    );
  }

  function refresh() {
    post('batch', {}).done(function (res) {
      renderBatch(res.data);
    });
  }

  box.on('change', '.faic-shots input', updateCost);
  updateCost();

  box.on('click', '.faic-create', function () {
    var photos = [];
    box.find('.faic-photos select').each(function () {
      var role = $(this).val();
      if (role) photos.push({ role: role, attachmentId: $(this).data('attachment') });
    });
    if (
      !photos.some(function (p) {
        return p.role === 'FRONT';
      })
    ) {
      msg(cfg.i18n.chooseRole);
      return;
    }
    var shots = box
      .find('.faic-shots input:checked')
      .map(function () {
        return this.value;
      })
      .get();
    var btn = $(this).prop('disabled', true);
    msg(cfg.i18n.creating);
    post('create', {
      key: (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).replace(
        /-/g,
        '',
      ),
      photos: photos,
      shots: shots,
      knitType: box.find('[name=faic_knitType]').val(),
      thickness: box.find('[name=faic_thickness]').val(),
      modelWearsSize: box.find('[name=faic_model_size]').val(),
      identityPackId: box.find('[name=faic_pack]').val(),
    })
      .done(function () {
        refresh();
      })
      .fail(function (xhr) {
        msg(errorText(xhr));
      })
      .always(function () {
        btn.prop('disabled', false);
      });
  });

  box.on('click', '.faic-publish', function () {
    var approve = [];
    box.find('.faic-cell').each(function () {
      var ids = $(this)
        .find('input:checked')
        .map(function () {
          return this.value;
        })
        .get();
      if (ids.length) approve.push({ jobId: $(this).data('job'), mediaIds: ids });
    });
    post('publish', { approve: approve, featuredShot: box.find('.faic-featured').val() })
      .done(function () {
        msg(cfg.i18n.published);
        refresh();
      })
      .fail(function (xhr) {
        msg(errorText(xhr));
      });
  });

  box.on('click', '.faic-add-photo', function () {
    var frame = wp.media({ multiple: false, library: { type: 'image' } });
    frame.on('select', function () {
      var a = frame.state().get('selection').first();
      post('add_gallery', { attachment: a.id }).done(function () {
        msg(cfg.i18n.added);
      });
    });
    frame.open();
  });

  if (box.data('batch')) refresh();
})(jQuery);
